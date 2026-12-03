/**
 * Provider-agnostic SQL database contract (ADR 0003).
 *
 * Implementations back onto Cloudflare D1, Turso/libSQL, or local SQLite while
 * guaranteeing parameterized queries and one atomic multi-statement unit: `batch()`.
 * There is deliberately no interactive transaction (reads in the middle of a
 * transaction): D1 cannot provide one, so the contract does not promise it.
 */

export type SqlParam = string | number | boolean | Uint8Array | null;

export interface SqlStatement {
  readonly sql: string;
  readonly params: readonly SqlParam[];
}

export interface QueryResult<TRow extends Record<string, unknown>> {
  readonly rows: readonly TRow[];
  readonly rowsWritten: number;
}

/** Thrown by `Database.batch()` when a batch is larger than `maxBatchSize`. */
export class DatabaseBatchLimitError extends Error {
  constructor(
    readonly statementCount: number,
    readonly maxBatchSize: number,
  ) {
    super(`Batch of ${statementCount} statements exceeds the limit of ${maxBatchSize}`);
    this.name = "DatabaseBatchLimitError";
  }
}

export interface Database {
  /** Largest number of statements one `batch()` accepts. Callers split bigger work themselves. */
  readonly maxBatchSize: number;
  query<TRow extends Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<QueryResult<TRow>>;
  execute(sql: string, params?: readonly SqlParam[]): Promise<{ readonly rowsWritten: number }>;
  /**
   * Runs all statements in order as one atomic unit: either every write is applied or none.
   * Rejects with `DatabaseBatchLimitError`, before running anything, when the batch is larger
   * than `maxBatchSize`. Results are in statement order.
   */
  batch(statements: readonly SqlStatement[]): Promise<readonly { readonly rowsWritten: number }[]>;
}
