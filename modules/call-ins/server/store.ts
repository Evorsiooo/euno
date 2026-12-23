/** The module's two tables: whether the show takes calls, and who is calling. */
import type { Database } from "../../../platform/contracts";

export const CALL_MIGRATIONS = [
  {
    tag: "call-ins/0001_create",
    sql: `CREATE TABLE call_ins_desk (
  id INTEGER PRIMARY KEY,
  open INTEGER NOT NULL
)
--> statement-breakpoint
CREATE TABLE call_ins_callers (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  seen_ms INTEGER NOT NULL,
  status TEXT NOT NULL,
  aired_ms INTEGER,
  muted INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT,
  room_ref TEXT,
  member_id TEXT
)`,
  },
] as const;

export interface Caller {
  readonly id: string;
  readonly keyHash: string;
  readonly name: string;
  readonly seenMs: number;
  readonly status: "waiting" | "air" | "ended";
  readonly airedMs: number | null;
  readonly muted: boolean;
  /** The room they were given a join for, or null before that. */
  readonly room: { readonly providerId: string; readonly roomRef: string; readonly memberId: string | null } | null;
}

type Row = { id: string; key_hash: string; name: string; seen_ms: number; status: Caller["status"]; aired_ms: number | null; muted: number; provider_id: string | null; room_ref: string | null; member_id: string | null };

const caller = (row: Row): Caller => ({
  id: row.id,
  keyHash: row.key_hash,
  name: row.name,
  seenMs: row.seen_ms,
  status: row.status,
  airedMs: row.aired_ms,
  muted: row.muted === 1,
  room: row.provider_id === null || row.room_ref === null ? null : { providerId: row.provider_id, roomRef: row.room_ref, memberId: row.member_id },
});

const COLUMNS = "id, key_hash, name, seen_ms, status, aired_ms, muted, provider_id, room_ref, member_id";

export async function deskIsOpen(database: Database): Promise<boolean> {
  const { rows } = await database.query<{ open: number }>("SELECT open FROM call_ins_desk WHERE id = 1");
  return rows[0]?.open === 1;
}

export async function setDeskOpen(database: Database, open: boolean): Promise<void> {
  await database.execute("INSERT INTO call_ins_desk (id, open) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET open = excluded.open", [open ? 1 : 0]);
}

/** Everyone still waiting or on air whose browser has been heard from since `since`, first come first. */
export async function presentCallers(database: Database, since: number): Promise<readonly Caller[]> {
  const { rows } = await database.query<Row>(`SELECT ${COLUMNS} FROM call_ins_callers WHERE status <> 'ended' AND seen_ms >= ? ORDER BY created_ms, id LIMIT 100`, [since]);
  return rows.map(caller);
}

export async function findCaller(database: Database, id: string): Promise<Caller | null> {
  const { rows } = await database.query<Row>(`SELECT ${COLUMNS} FROM call_ins_callers WHERE id = ?`, [id]);
  return rows[0] === undefined ? null : caller(rows[0]);
}

/** Adds a waiting caller, and drops rows of people who left long enough ago. */
export async function addCaller(database: Database, row: { id: string; keyHash: string; name: string }, goneBefore: number, now: number): Promise<void> {
  await database.batch([
    { sql: "DELETE FROM call_ins_callers WHERE seen_ms < ?", params: [goneBefore] },
    { sql: "INSERT INTO call_ins_callers (id, key_hash, name, created_ms, seen_ms, status) VALUES (?, ?, ?, ?, ?, 'waiting')", params: [row.id, row.keyHash, row.name, now, now] },
  ]);
}

export async function touchCaller(database: Database, id: string, now: number): Promise<void> {
  await database.execute("UPDATE call_ins_callers SET seen_ms = ? WHERE id = ?", [now, id]);
}

/** Puts a waiting caller on air. False when they are no longer waiting. */
export async function airCaller(database: Database, id: string, now: number): Promise<boolean> {
  const { rowsWritten } = await database.execute("UPDATE call_ins_callers SET status = 'air', aired_ms = ? WHERE id = ? AND status = 'waiting'", [now, id]);
  return rowsWritten > 0;
}

export async function muteCaller(database: Database, id: string, muted: boolean): Promise<boolean> {
  const { rowsWritten } = await database.execute("UPDATE call_ins_callers SET muted = ? WHERE id = ? AND status <> 'ended'", [muted ? 1 : 0, id]);
  return rowsWritten > 0;
}

export async function keepRoom(database: Database, id: string, room: NonNullable<Caller["room"]>): Promise<void> {
  await database.execute("UPDATE call_ins_callers SET provider_id = ?, room_ref = ?, member_id = ? WHERE id = ?", [room.providerId, room.roomRef, room.memberId, id]);
}

export async function markEnded(database: Database, id: string): Promise<void> {
  await database.execute("UPDATE call_ins_callers SET status = 'ended' WHERE id = ?", [id]);
}
