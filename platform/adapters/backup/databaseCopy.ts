import type { Database, SqlParam } from "../../contracts";

/**
 * Copies the app's tables out as plain rows and back in. It reads the table list from the database itself, so a module's
 * tables come too and a new table needs nothing here.
 */

/** Never in a backup: short-lived state and codes, counters, the record of migrations, and the backups' own tables. */
const LEFT_OUT = new Set(["schema_migrations", "rate_limits", "channel_leases", "pending_uploads", "password_reset_codes", "mcp_codes", "webhooks_outbox", "studio_sessions", "studio_cohosts", "voice_sessions", "usage_counters", "backup_storage", "backup_job", "backup_files"]);
/** Secrets the app made for itself stay with the install: a copy of a backup must not sign anyone in. */
const KEPT_ROWS: Readonly<Record<string, string>> = { app_settings: "key NOT LIKE 'secret.%' AND key NOT LIKE 'storage.imported.%' AND key NOT LIKE 'connections.imported.%'" };
/**
 * Never emptied, and a row already here wins: the account doing the restore, and the storages connected now, whose keys
 * are known to open (a backup's keys may be sealed with another install's secret).
 */
const CURRENT_WINS = new Set(["users", "storage_targets"]);
/** D1 allows 100 bound values in one statement. */
const MAX_VALUES = 100;
const NAME = /^[A-Za-z0-9_]+$/;

export type Row = Readonly<Record<string, string | number | null>>;

export interface TableCopy {
  /** Every table to copy, each after the tables it points to. */
  tables(): Promise<readonly string[]>;
  /** Up to `limit` rows after `after` (0 at the start), and where to carry on from (`null` at the end). */
  read(table: string, after: number, limit: number): Promise<{ readonly rows: readonly Row[]; readonly next: number | null }>;
  /** Empties these tables, but not the storages. `keepUser` stays, so whoever restores stays signed in. */
  clear(tables: readonly string[], keepUser: string): Promise<void>;
  /**
   * `null` when the rows went in together; otherwise they were written one by one, and this many were left out.
   */
  write(table: string, rows: readonly Row[]): Promise<number | null>;
}

/** Orders tables so each comes after the ones its foreign keys name. */
export function byDependency(tables: readonly { readonly name: string; readonly sql: string }[]): string[] {
  const names = new Set(tables.map((table) => table.name));
  const needs = new Map(tables.map((table) => [table.name, [...table.sql.matchAll(/REFERENCES\s+[`"[]?([A-Za-z0-9_]+)/gi)].map((match) => match[1] ?? "").filter((other) => other !== table.name && names.has(other))]));
  const done = new Set<string>();
  const visit = (name: string, path: ReadonlySet<string>): void => {
    if (done.has(name) || path.has(name)) return;
    for (const other of needs.get(name) ?? []) visit(other, new Set([...path, name]));
    done.add(name);
  };
  for (const name of [...names].sort()) visit(name, new Set());
  return [...done];
}

const quoted = (name: string): string => {
  if (!NAME.test(name)) throw new Error(`backup: bad name ${name}`);
  return `"${name}"`;
};

const orphaned = (error: unknown): boolean => /FOREIGN KEY/i.test(error instanceof Error ? `${error.message} ${String(error.cause)}` : String(error));

function inserts(table: string, columns: readonly string[], rows: readonly Row[], perStatement: number): { sql: string; params: SqlParam[] }[] {
  const clash = CURRENT_WINS.has(table) ? "IGNORE" : "REPLACE";
  const statements = [];
  for (let at = 0; at < rows.length; at += perStatement) {
    const slice = rows.slice(at, at + perStatement);
    const marks = slice.map(() => `(${columns.map(() => "?").join(", ")})`).join(", ");
    statements.push({
      sql: `INSERT OR ${clash} INTO ${quoted(table)} (${columns.map(quoted).join(", ")}) VALUES ${marks}`,
      params: slice.flatMap((row) => columns.map((column): SqlParam => row[column] ?? null)),
    });
  }
  return statements;
}

export function createTableCopy(db: Database): TableCopy {
  /** The columns the table has now: a backup from an older version may lack some, and a damaged one may invent some. */
  async function columnsOf(table: string): Promise<ReadonlySet<string>> {
    const found = await db.query<{ name: string }>(`SELECT name FROM pragma_table_info(?)`, [table]);
    return new Set(found.rows.map((row) => row.name));
  }

  return {
    async tables() {
      const found = await db.query<{ name: string; sql: string }>("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL");
      return byDependency(found.rows.filter((table) => !LEFT_OUT.has(table.name) && !/^(sqlite_|_cf_|d1_|__)/.test(table.name)));
    },

    async read(table, after, limit) {
      const filter = KEPT_ROWS[table];
      const found = await db.query<Record<string, string | number | null>>(
        `SELECT rowid AS "__rowid", * FROM ${quoted(table)} WHERE rowid > ?${filter === undefined ? "" : ` AND ${filter}`} ORDER BY rowid LIMIT ?`,
        [after, limit],
      );
      const last = found.rows.at(-1);
      return { rows: found.rows.map((found) => Object.fromEntries(Object.entries(found).filter(([column]) => column !== "__rowid"))), next: found.rows.length < limit || last === undefined ? null : Number(last.__rowid) };
    },

    async clear(tables, keepUser) {
      // Children first.
      const statements = [...tables].reverse().filter((table) => table !== "storage_targets").map((table) => {
        if (table === "users") return { sql: "DELETE FROM users WHERE id != ?", params: [keepUser] };
        const filter = KEPT_ROWS[table];
        return { sql: `DELETE FROM ${quoted(table)}${filter === undefined ? "" : ` WHERE ${filter}`}`, params: [] };
      });
      for (let at = 0; at < statements.length; at += db.maxBatchSize) await db.batch(statements.slice(at, at + db.maxBatchSize));
    },

    async write(table, rows) {
      const first = rows[0];
      if (first === undefined) return null;
      const have = await columnsOf(table);
      const columns = Object.keys(first).filter((column) => have.has(column));
      if (columns.length === 0) return null;
      try {
        const statements = inserts(table, columns, rows, Math.max(1, Math.floor(MAX_VALUES / columns.length)));
        for (let at = 0; at < statements.length; at += db.maxBatchSize) await db.batch(statements.slice(at, at + db.maxBatchSize));
        return null;
      } catch (error) {
        if (!orphaned(error)) throw error;
      }
      // The copy was taken while the station was in use, so a row may point at one made after its table was read.
      // Such a row is left out; the rest go in.
      let left = 0;
      for (const statement of inserts(table, columns, rows, 1)) {
        await db.execute(statement.sql, statement.params).catch((error: unknown) => {
          if (!orphaned(error)) throw error;
          left += 1;
        });
      }
      return left;
    },
  };
}
