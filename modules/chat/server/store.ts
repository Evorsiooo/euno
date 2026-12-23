/** The module's two tables. A sender is only ever a short-lived hash and a random id their browser keeps. */
import type { Database } from "../../../platform/contracts";

export const CHAT_MIGRATIONS = [
  {
    tag: "chat/0001_create",
    sql: `CREATE TABLE chat_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  created_ms INTEGER NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  staff INTEGER NOT NULL,
  sender TEXT NOT NULL,
  browser TEXT NOT NULL
)
--> statement-breakpoint
CREATE TABLE chat_muted (
  key TEXT PRIMARY KEY,
  browser TEXT NOT NULL,
  name TEXT NOT NULL,
  muted_ms INTEGER NOT NULL
)`,
  },
] as const;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface Message {
  readonly id: number;
  readonly atUtcMs: number;
  readonly name: string;
  readonly text: string;
  readonly staff: boolean;
}

/** Oldest first, the newest `count` that are still young enough. */
export async function recentMessages(database: Database, count: number, keepHours: number, now: number): Promise<readonly Message[]> {
  const { rows } = await database.query<{ seq: number; created_ms: number; name: string; text: string; staff: number }>(
    "SELECT seq, created_ms, name, text, staff FROM chat_messages WHERE created_ms >= ? ORDER BY seq DESC LIMIT ?",
    [now - keepHours * HOUR_MS, count],
  );
  return rows.map((row) => ({ id: row.seq, atUtcMs: row.created_ms, name: row.name, text: row.text, staff: row.staff === 1 })).reverse();
}

export async function isMuted(database: Database, sender: string, browser: string, muteDays: number, now: number): Promise<boolean> {
  const { rows } = await database.query("SELECT key FROM chat_muted WHERE (key = ? OR browser = ?) AND muted_ms >= ? LIMIT 1", [sender, browser, now - muteDays * DAY_MS]);
  return rows.length > 0;
}

export interface NewMessage {
  readonly name: string;
  readonly text: string;
  readonly staff: boolean;
  readonly sender: string;
  readonly browser: string;
}

/** Adds one message and drops what is too old or no longer shown. */
export async function addMessage(database: Database, message: NewMessage, limits: { readonly keepHours: number; readonly shownMessages: number }, now: number): Promise<Message | null> {
  await database.batch([
    {
      sql: "INSERT INTO chat_messages (created_ms, name, text, staff, sender, browser) VALUES (?, ?, ?, ?, ?, ?)",
      params: [now, message.name, message.text, message.staff ? 1 : 0, message.sender, message.browser],
    },
    { sql: "DELETE FROM chat_messages WHERE created_ms < ?", params: [now - limits.keepHours * HOUR_MS] },
    { sql: "DELETE FROM chat_messages WHERE seq <= (SELECT seq FROM chat_messages ORDER BY seq DESC LIMIT 1 OFFSET ?)", params: [limits.shownMessages] },
  ]);
  const { rows } = await database.query<{ seq: number }>("SELECT seq FROM chat_messages WHERE created_ms = ? AND browser = ? AND name = ? AND text = ? ORDER BY seq DESC LIMIT 1", [now, message.browser, message.name, message.text]);
  const seq = rows[0]?.seq;
  return seq === undefined ? null : { id: seq, atUtcMs: now, name: message.name, text: message.text, staff: message.staff };
}

export async function deleteMessage(database: Database, id: number): Promise<boolean> {
  const { rowsWritten } = await database.execute("DELETE FROM chat_messages WHERE seq = ?", [id]);
  return rowsWritten > 0;
}

/** Mutes whoever wrote one message and removes what they wrote. The removed ids, or null when the message is gone. */
export async function muteWriter(database: Database, id: number, muteDays: number, now: number): Promise<readonly number[] | null> {
  const { rows } = await database.query<{ sender: string; browser: string; name: string }>("SELECT sender, browser, name FROM chat_messages WHERE seq = ? AND staff = 0", [id]);
  const row = rows[0];
  if (row === undefined) return null;
  const theirs = await database.query<{ seq: number }>("SELECT seq FROM chat_messages WHERE staff = 0 AND (sender = ? OR browser = ?)", [row.sender, row.browser]);
  await database.batch([
    {
      sql: "INSERT INTO chat_muted (key, browser, name, muted_ms) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET browser = excluded.browser, name = excluded.name, muted_ms = excluded.muted_ms",
      params: [row.sender, row.browser, row.name, now],
    },
    { sql: "DELETE FROM chat_messages WHERE staff = 0 AND (sender = ? OR browser = ?)", params: [row.sender, row.browser] },
    { sql: "DELETE FROM chat_muted WHERE muted_ms < ?", params: [now - muteDays * DAY_MS] },
  ]);
  return theirs.rows.map((message) => message.seq);
}

export async function mutedPeople(database: Database, muteDays: number, count: number, now: number): Promise<readonly { readonly id: string; readonly name: string; readonly atUtcMs: number }[]> {
  // The browser id stands for the person here: the address key is never sent out.
  const { rows } = await database.query<{ browser: string; name: string; muted_ms: number }>(
    "SELECT browser, name, MAX(muted_ms) AS muted_ms FROM chat_muted WHERE muted_ms >= ? GROUP BY browser ORDER BY muted_ms DESC LIMIT ?",
    [now - muteDays * DAY_MS, count],
  );
  return rows.map((row) => ({ id: row.browser, name: row.name, atUtcMs: row.muted_ms }));
}

export async function unmute(database: Database, browser: string): Promise<boolean> {
  const { rowsWritten } = await database.execute("DELETE FROM chat_muted WHERE browser = ?", [browser]);
  return rowsWritten > 0;
}
