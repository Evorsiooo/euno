import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type {
  Database,
  DatabaseTransaction,
  QueryResult,
  SqlParam,
  SqlStatement,
} from "../../contracts";

function toSqliteParams(params: readonly SqlParam[]): SQLInputValue[] {
  return params.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));
}

/**
 * Vendor-free local SQLite implementation of `Database` backed by Node's built-in
 * `node:sqlite` (`DatabaseSync`) engine (ADR 0003).
 *
 * Serializes `batch()` and `transaction()` calls through an internal promise queue
 * so concurrent callers on the same connection never collide on `BEGIN IMMEDIATE`.
 */
export class LocalDatabase implements Database {
  private readonly db: DatabaseSync;
  private txQueue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(filename = ":memory:") {
    if (typeof filename !== "string" || filename.trim().length === 0) {
      throw new Error("LocalDatabase filename must be a non-empty string");
    }
    this.db = new DatabaseSync(filename, { enableForeignKeyConstraints: true });
  }

  /** Applies raw multi-statement SQL (e.g. Drizzle schema migrations) synchronously. */
  execRaw(sql: string): void {
    this.assertOpen();
    this.db.exec(sql);
  }

  /** Closes the underlying SQLite connection deterministically. */
  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }

  /** Executes a parameterized SQL query and returns matching rows. */
  async query<TRow extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<QueryResult<TRow>> {
    this.assertOpen();
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...toSqliteParams(params)) as TRow[];
    return { rows, rowsWritten: 0 };
  }

  /** Executes a parameterized SQL mutation and returns affected `rowsWritten`. */
  async execute(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<{ readonly rowsWritten: number }> {
    this.assertOpen();
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...toSqliteParams(params));
    return { rowsWritten: Number(result.changes) };
  }

  /** Executes all `statements` atomically inside a single SQLite transaction. */
  async batch(
    statements: readonly SqlStatement[],
  ): Promise<readonly { readonly rowsWritten: number }[]> {
    this.assertOpen();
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

  /** Executes `fn` inside a serialized `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` scope. */
  async transaction<T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
    this.assertOpen();
    const run = async (): Promise<T> => {
      this.assertOpen();
      this.db.exec("BEGIN IMMEDIATE");
      const tx: DatabaseTransaction = {
        query: (sql, params) => this.query(sql, params),
        execute: (sql, params) => this.execute(sql, params),
      };
      try {
        const result = await fn(tx);
        this.db.exec("COMMIT");
        return result;
      } catch (err) {
        this.safeRollback();
        throw err;
      }
    };

    const next = this.txQueue.then(run, run);
    this.txQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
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
