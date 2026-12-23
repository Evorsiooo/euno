import type { Client, InStatement, InValue } from "@libsql/client";
import { DatabaseBatchLimitError } from "../../contracts";
import type { Database, QueryResult, SqlParam, SqlStatement } from "../../contracts";

/** The part of the `@libsql/client` client this adapter uses. Tests and hosts may pass the real client. */
export type LibsqlClientLike = Pick<Client, "execute" | "batch">;

export interface LibsqlDatabaseOptions {
  /**
   * Largest `batch()` this adapter accepts. Turso documents no statement-count limit that we
   * have verified, so the default is no limit; set it if a plan or a proxy imposes one.
   */
  readonly maxBatchSize?: number;
  /** Told the rows each call returned and changed, so the host can count them. */
  readonly onRows?: (read: number, written: number) => void;
}

function toArgs(params: readonly SqlParam[]): InValue[] {
  // The client takes booleans, but 0/1 is what D1 and `LocalDatabase` store, so all three agree.
  return params.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));
}

function toStatement(sql: string, params: readonly SqlParam[]): InStatement {
  return { sql, args: toArgs(params) };
}

/**
 * `Database` on a libSQL database (Turso over HTTP, or a local libSQL file) through
 * `@libsql/client` (ADR 0003). `batch()` is the client's write batch: one transaction, all
 * statements apply or none. There is no interactive transaction, as in the contract.
 *
 * Known difference: for a statement that returns rows (such as `INSERT ... RETURNING`) the client
 * reports `rowsAffected` as 0 (read in `@libsql/client` 0.18's `sqlite3.js`; INFERRED for Turso over HTTP),
 * so `rowsWritten` from `query()` is not reliable there; callers count the returned rows instead.
 *
 * Rows are counted as returned and changed. The client's result carries no figure for rows scanned
 * (VERIFIED in `@libsql/client` 0.18 types), so this is below what a provider that bills scanned rows counts.
 */
export class LibsqlDatabase implements Database {
  readonly maxBatchSize: number;
  private readonly client: LibsqlClientLike;

  private readonly onRows: (read: number, written: number) => void;

  constructor(client: LibsqlClientLike, options: LibsqlDatabaseOptions = {}) {
    const maxBatchSize = options.maxBatchSize ?? Number.POSITIVE_INFINITY;
    if (!(maxBatchSize >= 1)) {
      throw new RangeError("maxBatchSize must be >= 1");
    }
    this.client = client;
    this.maxBatchSize = maxBatchSize;
    this.onRows = options.onRows ?? (() => undefined);
  }

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<QueryResult<TRow>> {
    const result = await this.client.execute(toStatement(sql, params));
    // A libSQL row is an array-like with the column names as properties; copy it to a plain object.
    const rows = result.rows.map((row) => {
      const plain: Record<string, unknown> = {};
      result.columns.forEach((name, index) => {
        plain[name] = row[index];
      });
      return plain as TRow;
    });
    this.onRows(rows.length, result.rowsAffected);
    return { rows, rowsWritten: result.rowsAffected };
  }

  async execute(sql: string, params: readonly SqlParam[] = []): Promise<{ readonly rowsWritten: number }> {
    const result = await this.client.execute(toStatement(sql, params));
    this.onRows(0, result.rowsAffected);
    return { rowsWritten: result.rowsAffected };
  }

  async batch(statements: readonly SqlStatement[]): Promise<readonly { readonly rowsWritten: number }[]> {
    if (statements.length > this.maxBatchSize) {
      throw new DatabaseBatchLimitError(statements.length, this.maxBatchSize);
    }
    if (statements.length === 0) {
      return [];
    }
    const results = await this.client.batch(
      statements.map((statement) => toStatement(statement.sql, statement.params)),
      "write",
    );
    this.onRows(0, results.reduce((total, result) => total + result.rowsAffected, 0));
    return results.map((result) => ({ rowsWritten: result.rowsAffected }));
  }
}
