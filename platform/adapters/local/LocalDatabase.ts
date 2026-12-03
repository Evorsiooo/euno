import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { DatabaseBatchLimitError } from "../../contracts";
import type { Database, QueryResult, SqlParam, SqlStatement } from "../../contracts";

/** Statement runner handed to `LocalDatabase.transaction()`. Local only: not part of the `Database` contract. */
export interface LocalTransaction {
  query<TRow extends Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<QueryResult<TRow>>;
  execute(sql: string, params?: readonly SqlParam[]): Promise<{ readonly rowsWritten: number }>;
}

/** Configuration options for `LocalDatabase`. */
export interface LocalDatabaseOptions {
  /** Maximum statements per `batch()`. Defaults to no limit. */
  readonly maxBatchSize?: number;
}

function toSqliteParams(params: readonly SqlParam[]): SQLInputValue[] {
  return params.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));
}

/**
 * Vendor-free local SQLite implementation of `Database` backed by Node's built-in
 * `node:sqlite` (`DatabaseSync`) engine (ADR 0003).
 *
 * Every call (`query`, `execute`, `batch`, `transaction`) goes through one promise queue,
 * so a plain call can never run inside another caller's open transaction.
 */
export class LocalDatabase implements Database {
  readonly maxBatchSize: number;
  private readonly db: DatabaseSync;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(filename = ":memory:", options: LocalDatabaseOptions = {}) {
    if (typeof filename !== "string" || filename.trim().length === 0) {
      throw new Error("LocalDatabase filename must be a non-empty string");
    }
    const maxBatchSize = options.maxBatchSize ?? Number.POSITIVE_INFINITY;
    if (!(maxBatchSize >= 1)) {
      throw new RangeError("maxBatchSize must be >= 1");
    }
    this.maxBatchSize = maxBatchSize;
    this.db = new DatabaseSync(filename, { enableForeignKeyConstraints: true });
  }

  /** Applies raw multi-statement SQL (e.g. Drizzle schema migrations) synchronously. */
  execRaw(sql: string): void {
    this.assertOpen();
    this.db.exec(sql);
  }

  /** Closes the connection. Calls queued before `close()` that have not started reject as closed; do not close with a transaction still running. */
  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }

  /** Executes a parameterized SQL query and returns matching rows. */
  query<TRow extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<QueryResult<TRow>> {
    return this.enqueue(async () => this.runQuery<TRow>(sql, params));
  }

  /** Executes a parameterized SQL mutation and returns affected `rowsWritten`. */
  execute(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<{ readonly rowsWritten: number }> {
    return this.enqueue(async () => this.runExecute(sql, params));
  }

  /** Executes all `statements` atomically inside one SQLite transaction. */
  async batch(
    statements: readonly SqlStatement[],
  ): Promise<readonly { readonly rowsWritten: number }[]> {
    this.assertOpen();
    if (statements.length > this.maxBatchSize) {
      throw new DatabaseBatchLimitError(statements.length, this.maxBatchSize);
    }
    if (statements.length === 0) {
      return [];
    }
    return this.transaction(async (tx) => {
      const results: { readonly rowsWritten: number }[] = [];
      for (const stmt of statements) {
        results.push(await tx.execute(stmt.sql, stmt.params));
      }
      return results;
    });
  }

  /** Executes `fn` inside a `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` scope. Local only: other hosts have no equivalent.
   * Use `tx`, never the outer `LocalDatabase`, inside `fn`: outer calls queue behind this transaction and hang. */
  transaction<T>(fn: (tx: LocalTransaction) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      this.db.exec("BEGIN IMMEDIATE");
      const tx: LocalTransaction = {
        query: async (sql, params = []) => this.runQuery(sql, params),
        execute: async (sql, params = []) => this.runExecute(sql, params),
      };
      try {
        const result = await fn(tx);
        this.db.exec("COMMIT");
        return result;
      } catch (err) {
        this.safeRollback();
        throw err;
      }
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      this.assertOpen();
      return task();
    };
    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private runQuery<TRow extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[],
  ): QueryResult<TRow> {
    const rows = this.db.prepare(sql).all(...toSqliteParams(params)) as TRow[];
    return { rows, rowsWritten: 0 };
  }

  private runExecute(sql: string, params: readonly SqlParam[]): { readonly rowsWritten: number } {
    const result = this.db.prepare(sql).run(...toSqliteParams(params));
    return { rowsWritten: Number(result.changes) };
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error("LocalDatabase connection is closed");
    }
  }

  private safeRollback(): void {
    try {
      this.db.exec("ROLLBACK");
    } catch (rollbackErr) {
      void rollbackErr;
    }
  }
}
