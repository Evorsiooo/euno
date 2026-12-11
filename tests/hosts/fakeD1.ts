import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/**
 * A D1 binding backed by real SQLite (`node:sqlite`), so host tests run the real migrations and
 * real queries. Covers what the adapter uses: `prepare().bind().all/run` and `batch()` (atomic).
 */
export class FakeD1 {
  readonly sqlite = new DatabaseSync(":memory:");
  /** Statements that must fail, for failure tests: matched by substring. */
  failOn: string | null = null;

  prepare(sql: string) {
    const make = (params: SQLInputValue[]) => ({
      sql,
      params,
      bind: (...next: SQLInputValue[]) => make(next),
      all: async () => this.run(sql, params, true),
      run: async () => this.run(sql, params, false),
    });
    return make([]);
  }

  async batch(statements: readonly { sql: string; params: SQLInputValue[] }[]) {
    this.sqlite.exec("BEGIN");
    try {
      const out = statements.map((statement) => this.runSync(statement.sql, statement.params, false));
      this.sqlite.exec("COMMIT");
      return out;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  private async run(sql: string, params: SQLInputValue[], wantRows: boolean) {
    return this.runSync(sql, params, wantRows);
  }

  private runSync(sql: string, params: SQLInputValue[], wantRows: boolean) {
    if (this.failOn !== null && sql.includes(this.failOn)) {
      throw new Error("forced failure");
    }
    const statement = this.sqlite.prepare(sql);
    if (wantRows) {
      return { results: statement.all(...params) as Record<string, unknown>[], meta: { rows_read: 0, rows_written: 0 } };
    }
    const info = statement.run(...params);
    return { results: [], meta: { rows_read: 0, rows_written: Number(info.changes) } };
  }
}
