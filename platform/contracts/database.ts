/**
 * Provider-agnostic SQL database contract (ADR 0003).
 *
 * Implementations back onto Cloudflare D1, Turso/libSQL, or local SQLite via
 * Drizzle while guaranteeing parameterized queries, bounded result sets, and
 * atomic multi-statement transactions.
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

export interface DatabaseTransaction {
  query<TRow extends Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<QueryResult<TRow>>;
  execute(sql: string, params?: readonly SqlParam[]): Promise<{ readonly rowsWritten: number }>;
}

export interface Database extends DatabaseTransaction {
  /** Executes statements atomically in order, rolling back all writes on error. */
  batch(statements: readonly SqlStatement[]): Promise<readonly { readonly rowsWritten: number }[]>;
  /** Runs a multi-step read/write sequence inside an atomic transaction. */
  transaction<T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T>;
}
