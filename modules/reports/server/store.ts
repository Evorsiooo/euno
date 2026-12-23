/** The module's two tables. A sender is only ever a short-lived hash and a random id their browser keeps. */
import type { Database, SqlParam } from "../../../platform/contracts";

export const REPORT_MIGRATIONS = [
  {
    tag: "reports/0001_create",
    sql: `CREATE TABLE reports_items (
  id TEXT PRIMARY KEY,
  created_ms INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  subject TEXT NOT NULL,
  sender TEXT NOT NULL,
  browser TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0
)
--> statement-breakpoint
CREATE INDEX reports_items_list ON reports_items (done, created_ms, id)
--> statement-breakpoint
CREATE TABLE reports_muted (
  key TEXT PRIMARY KEY,
  muted_ms INTEGER NOT NULL
)`,
  },
] as const;

export const REASONS = ["sound", "mix", "details"] as const;
export type Reason = (typeof REASONS)[number];

export interface NewReport {
  readonly reason: Reason;
  readonly note: string;
  /** What was playing, in words, or empty. */
  readonly subject: string;
  readonly sender: string;
  readonly browser: string;
}

export async function isMuted(database: Database, sender: string, browser: string): Promise<boolean> {
  const { rows } = await database.query("SELECT key FROM reports_muted WHERE key IN (?, ?) LIMIT 1", [sender, browser]);
  return rows.length > 0;
}

/** Adds one report, then drops what is too old or too many. */
export async function addReport(database: Database, report: NewReport, limits: { readonly keepDays: number; readonly maxKept: number }, now: number): Promise<void> {
  const oldest = now - limits.keepDays * 86_400_000;
  await database.batch([
    {
      sql: "INSERT INTO reports_items (id, created_ms, reason, note, subject, sender, browser) VALUES (?, ?, ?, ?, ?, ?, ?)",
      params: [crypto.randomUUID(), now, report.reason, report.note, report.subject, report.sender, report.browser],
    },
    { sql: "DELETE FROM reports_items WHERE created_ms < ?", params: [oldest] },
    { sql: "DELETE FROM reports_muted WHERE muted_ms < ?", params: [oldest] },
    {
      // Keeps the newest unanswered ones: everything past the cap in that order goes.
      sql: "DELETE FROM reports_items WHERE id IN (SELECT id FROM reports_items ORDER BY done, created_ms DESC, id DESC LIMIT -1 OFFSET ?)",
      params: [limits.maxKept],
    },
  ]);
}

type Row = { id: string; created_ms: number; reason: string; note: string; subject: string; done: number; muted: number };

export interface ReportPage {
  readonly reports: readonly { readonly id: string; readonly atUtcMs: number; readonly reason: string; readonly note: string; readonly subject: string; readonly done: boolean; readonly muted: boolean }[];
  /** Pass back as `before` for the next page, or null on the last. */
  readonly next: string | null;
}

/** Newest first. `before` is the `next` of the page before. */
export async function listReports(database: Database, done: boolean, before: string | null, size: number): Promise<ReportPage> {
  const params: SqlParam[] = [done ? 1 : 0];
  let after = "";
  if (before !== null) {
    const cut = before.indexOf(":");
    const at = Number(before.slice(0, cut));
    after = "AND (created_ms < ? OR (created_ms = ? AND id < ?))";
    params.push(at, at, before.slice(cut + 1));
  }
  const { rows } = await database.query<Row>(
    `SELECT id, created_ms, reason, note, subject, done,
       EXISTS (SELECT 1 FROM reports_muted m WHERE m.key IN (r.sender, r.browser)) AS muted
     FROM reports_items r WHERE done = ? ${after} ORDER BY created_ms DESC, id DESC LIMIT ?`,
    [...params, size + 1],
  );
  const page = rows.slice(0, size);
  const last = page.at(-1);
  return {
    reports: page.map((row) => ({ id: row.id, atUtcMs: row.created_ms, reason: row.reason, note: row.note, subject: row.subject, done: row.done === 1, muted: row.muted === 1 })),
    next: rows.length > size && last !== undefined ? `${last.created_ms}:${last.id}` : null,
  };
}

export async function markReport(database: Database, id: string, done: boolean): Promise<boolean> {
  const { rowsWritten } = await database.execute("UPDATE reports_items SET done = ? WHERE id = ?", [done ? 1 : 0, id]);
  return rowsWritten > 0;
}

/** Mutes or unmutes whoever sent one report. False when the report is gone. */
export async function muteSender(database: Database, id: string, muted: boolean, now: number): Promise<boolean> {
  const { rows } = await database.query<{ sender: string; browser: string }>("SELECT sender, browser FROM reports_items WHERE id = ?", [id]);
  const row = rows[0];
  if (row === undefined) return false;
  const keys = [row.sender, row.browser];
  await database.batch(
    keys.map((key) =>
      muted
        ? { sql: "INSERT INTO reports_muted (key, muted_ms) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET muted_ms = excluded.muted_ms", params: [key, now] }
        : { sql: "DELETE FROM reports_muted WHERE key = ?", params: [key] },
    ),
  );
  return true;
}
