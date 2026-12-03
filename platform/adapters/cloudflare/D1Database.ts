import { DatabaseBatchLimitError } from "../../contracts";
import type { Database, QueryResult, SqlParam, SqlStatement } from "../../contracts";

const DEFAULT_MAX_BATCH_SIZE = 100;

/** Configuration options for `CloudflareD1Database`. */
export interface CloudflareD1DatabaseOptions {
  /** Maximum statements per `batch()` (`>= 1`, defaults to `100`). Set it from the plan's real limit. */
  readonly maxBatchSize?: number;
}

function bindSqlParams(params: readonly SqlParam[]): unknown[] {
  return params.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));
}

function extractRowsWritten(meta: D1Meta): number {
  return meta.changes ?? meta.rows_written ?? 0;
}

/**
 * Cloudflare D1 implementation of the `Database` contract (ADR 0003).
 *
 * `batch()` is the only atomic unit: D1 runs one `db.batch()` call as a single
 * transaction. A batch over `maxBatchSize` is rejected instead of split, because
 * splitting would silently give up atomicity. D1 has no interactive transaction,
 * so the contract has none either. Booleans are bound as `0`/`1`.
 */
export class CloudflareD1Database implements Database {
  readonly maxBatchSize: number;
  private readonly db: D1Database;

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
  }

  /** Executes a parameterized SQL query and returns typed rows plus `rowsWritten`. */
  async query<TRow extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<QueryResult<TRow>> {
    const result = await this.bind(sql, params).all<TRow>();
    return { rows: result.results, rowsWritten: extractRowsWritten(result.meta) };
  }

  /** Executes a parameterized SQL mutation and returns affected `rowsWritten`. */
  async execute(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<{ readonly rowsWritten: number }> {
    const result = await this.bind(sql, params).run();
    return { rowsWritten: extractRowsWritten(result.meta) };
  }

  /** Runs all statements in one D1 `batch()` call: all writes apply or none. */
  async batch(
    statements: readonly SqlStatement[],
  ): Promise<readonly { readonly rowsWritten: number }[]> {
    if (statements.length > this.maxBatchSize) {
      throw new DatabaseBatchLimitError(statements.length, this.maxBatchSize);
    }
    if (statements.length === 0) {
      return [];
    }
    const results = await this.db.batch(statements.map((stmt) => this.bind(stmt.sql, stmt.params)));
    return results.map((item) => ({ rowsWritten: extractRowsWritten(item.meta) }));
  }

  private bind(sql: string, params: readonly SqlParam[]): D1PreparedStatement {
    return this.db.prepare(sql).bind(...bindSqlParams(params));
  }
}
