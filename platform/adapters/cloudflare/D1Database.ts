import type {
  Database,
  DatabaseTransaction,
  QueryResult,
  SqlParam,
  SqlStatement,
  UsageRecorder,
} from "../../contracts";

const DEFAULT_MAX_BATCH_SIZE = 100;

/** Configuration options for `CloudflareD1Database`. */
export interface CloudflareD1DatabaseOptions {
  /** Maximum statements per D1 `batch()` call (`>= 1`, defaults to `100`). */
  readonly maxBatchSize?: number;
  /** Counts billed rows (`db.rows_read`, `db.rows_written`) under `provider`; both must be declared in the registry. */
  readonly usage?: { readonly recorder: UsageRecorder; readonly provider: string };
}

function bindSqlParams(params: readonly SqlParam[]): unknown[] {
  return params.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));
}

function extractRowsWritten(meta: D1Meta): number {
  return meta.changes ?? meta.rows_written ?? 0;
}

function billedRows(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Cloudflare D1 implementation of the `Database` contract (ADR 0003).
 *
 * Normalizes boolean bindings to SQLite integers (`0`/`1`), chunks large `batch()`
 * mutations to stay within free-tier batch limits, and anchors `transaction()`
 * to a `first-primary` `D1DatabaseSession` for sequential consistency.
 */
export class CloudflareD1Database implements Database {
  private readonly db: D1Database;
  private readonly maxBatchSize: number;
  private readonly usage: CloudflareD1DatabaseOptions["usage"];

  constructor(db: D1Database, options: CloudflareD1DatabaseOptions = {}) {
    if (!db) {
      throw new Error("CloudflareD1Database requires a D1Database binding");
    }
    const maxBatchSize = options.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE;
    if (!Number.isInteger(maxBatchSize) || maxBatchSize < 1) {
      throw new RangeError("maxBatchSize must be an integer >= 1");
    }
    this.db = db;
    this.maxBatchSize = maxBatchSize;
    this.usage = options.usage;
  }

  /** Counts the rows D1 reports as read and written for one statement. */
  private countUsage(meta: D1Meta): void {
    if (this.usage === undefined) {
      return;
    }
    this.usage.recorder.recordUsage("db.rows_read", this.usage.provider, billedRows(meta.rows_read));
    this.usage.recorder.recordUsage("db.rows_written", this.usage.provider, billedRows(meta.rows_written));
  }

  /** Executes a parameterized SQL query and returns typed rows plus `rowsWritten`. */
  async query<TRow extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<QueryResult<TRow>> {
    return this.runQuery<TRow>(this.db, sql, params);
  }

  /** Executes a parameterized SQL mutation and returns affected `rowsWritten`. */
  async execute(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<{ readonly rowsWritten: number }> {
    return this.runExecute(this.db, sql, params);
  }

  /**
   * Executes statements in D1 `batch()` chunks of up to `maxBatchSize`.
   * Each chunk executes inside an atomic D1 SQLite transaction.
   */
  async batch(
    statements: readonly SqlStatement[],
  ): Promise<readonly { readonly rowsWritten: number }[]> {
    if (statements.length === 0) {
      return [];
    }
    const outcomes: { readonly rowsWritten: number }[] = [];
    for (let offset = 0; offset < statements.length; offset += this.maxBatchSize) {
      const chunk = statements.slice(offset, offset + this.maxBatchSize);
      const prepared = chunk.map((stmt) =>
        this.db.prepare(stmt.sql).bind(...bindSqlParams(stmt.params)),
      );
      const results = await this.db.batch(prepared);
      for (const item of results) {
        this.countUsage(item.meta);
        outcomes.push({ rowsWritten: extractRowsWritten(item.meta) });
      }
    }
    return outcomes;
  }

  /**
   * Runs `fn` against a `first-primary` `D1DatabaseSession` so reads observe
   * preceding writes in order. Note: D1 forbids SQL `BEGIN`/`ROLLBACK` statements;
   * multi-statement atomic rollback on D1 should use `batch()`.
   */
  async transaction<T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
    const runner =
      typeof this.db.withSession === "function"
        ? this.db.withSession("first-primary")
        : this.db;
    const tx: DatabaseTransaction = {
      query: <TRow extends Record<string, unknown>>(
        sql: string,
        params: readonly SqlParam[] = [],
      ) => this.runQuery<TRow>(runner, sql, params),
      execute: (sql: string, params: readonly SqlParam[] = []) =>
        this.runExecute(runner, sql, params),
    };
    return fn(tx);
  }

  private async runQuery<TRow extends Record<string, unknown>>(
    runner: Pick<D1Database, "prepare">,
    sql: string,
    params: readonly SqlParam[],
  ): Promise<QueryResult<TRow>> {
    const stmt = runner.prepare(sql).bind(...bindSqlParams(params));
    const result = await stmt.all<TRow>();
    this.countUsage(result.meta);
    return {
      rows: result.results,
      rowsWritten: extractRowsWritten(result.meta),
    };
  }

  private async runExecute(
    runner: Pick<D1Database, "prepare">,
    sql: string,
    params: readonly SqlParam[],
  ): Promise<{ readonly rowsWritten: number }> {
    const stmt = runner.prepare(sql).bind(...bindSqlParams(params));
    const result = await stmt.run();
    this.countUsage(result.meta);
    return { rowsWritten: extractRowsWritten(result.meta) };
  }
}
