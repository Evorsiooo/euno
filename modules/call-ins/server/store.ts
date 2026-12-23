/** The module's two tables: whether the show takes calls, and who is calling. */
import type { Database, JoinDescriptor } from "../../../platform/contracts";

export const CALL_MIGRATIONS = [
  {
    tag: "call-ins/0001_create",
    sql: `CREATE TABLE call_ins_desk (
  id INTEGER PRIMARY KEY,
  show_id TEXT
)
--> statement-breakpoint
CREATE TABLE call_ins_callers (
  id TEXT PRIMARY KEY,
  show_id TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  seen_ms INTEGER NOT NULL,
  status TEXT NOT NULL,
  aired_ms INTEGER,
  muted INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT,
  room_ref TEXT,
  member_id TEXT,
  join_json TEXT,
  claimed_ms INTEGER NOT NULL DEFAULT 0
)`,
  },
] as const;

export interface Caller {
  readonly id: string;
  /** The show they called. */
  readonly showId: string;
  readonly keyHash: string;
  readonly name: string;
  readonly seenMs: number;
  readonly status: "waiting" | "air" | "ended";
  readonly airedMs: number | null;
  readonly muted: boolean;
  /** The room they were given a join for, or null before that. */
  readonly room: { readonly providerId: string; readonly roomRef: string; readonly memberId: string | null } | null;
  /** That join, so asking again costs no second one. */
  readonly join: JoinDescriptor | null;
}

type Row = { id: string; key_hash: string; name: string; seen_ms: number; status: Caller["status"]; aired_ms: number | null; muted: number; provider_id: string | null; room_ref: string | null; member_id: string | null; show_id: string; join_json: string | null };

const caller = (row: Row): Caller => ({
  id: row.id,
  showId: row.show_id,
  keyHash: row.key_hash,
  name: row.name,
  seenMs: row.seen_ms,
  status: row.status,
  airedMs: row.aired_ms,
  muted: row.muted === 1,
  room: row.provider_id === null || row.room_ref === null ? null : { providerId: row.provider_id, roomRef: row.room_ref, memberId: row.member_id },
  join: row.join_json === null ? null : (JSON.parse(row.join_json) as JoinDescriptor),
});

const COLUMNS = "id, key_hash, name, seen_ms, status, aired_ms, muted, provider_id, room_ref, member_id, show_id, join_json";

/** The show that calls are being taken for, or null. */
export async function deskShow(database: Database): Promise<string | null> {
  const { rows } = await database.query<{ show_id: string | null }>("SELECT show_id FROM call_ins_desk WHERE id = 1");
  return rows[0]?.show_id ?? null;
}

export async function setDeskShow(database: Database, showId: string | null): Promise<void> {
  await database.execute("INSERT INTO call_ins_desk (id, show_id) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET show_id = excluded.show_id", [showId]);
}

/** Everyone whose call has not been ended, first come first. */
export async function openCallers(database: Database): Promise<readonly Caller[]> {
  const { rows } = await database.query<Row>(`SELECT ${COLUMNS} FROM call_ins_callers WHERE status <> 'ended' ORDER BY created_ms, id LIMIT 100`);
  return rows.map(caller);
}

export async function findCaller(database: Database, id: string): Promise<Caller | null> {
  const { rows } = await database.query<Row>(`SELECT ${COLUMNS} FROM call_ins_callers WHERE id = ?`, [id]);
  return rows[0] === undefined ? null : caller(rows[0]);
}

/** Adds a waiting caller, and drops the rows of calls that were ended long enough ago. */
export async function addCaller(database: Database, row: { id: string; showId: string; keyHash: string; name: string }, goneBefore: number, now: number): Promise<void> {
  await database.batch([
    { sql: "DELETE FROM call_ins_callers WHERE status = 'ended' AND seen_ms < ?", params: [goneBefore] },
    { sql: "INSERT INTO call_ins_callers (id, show_id, key_hash, name, created_ms, seen_ms, status) VALUES (?, ?, ?, ?, ?, ?, 'waiting')", params: [row.id, row.showId, row.keyHash, row.name, now, now] },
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

/**
 * Takes the right to fetch a join, so requests sent together get one between them. `had` is the join the request saw:
 * a request that looked before another saved a newer one is refused.
 */
/** Forgets a caller's saved join, so the next one they ask for is new. The room they were in is kept. */
export async function forgetJoin(database: Database, id: string): Promise<void> {
  await database.execute("UPDATE call_ins_callers SET join_json = NULL, claimed_ms = 0 WHERE id = ?", [id]);
}

export async function claimJoin(database: Database, id: string, had: JoinDescriptor | null, staleBefore: number, now: number): Promise<boolean> {
  const { rowsWritten } = await database.execute("UPDATE call_ins_callers SET claimed_ms = ? WHERE id = ? AND status = 'air' AND claimed_ms <= ? AND join_json IS ?", [now, id, staleBefore, had === null ? null : JSON.stringify(had)]);
  return rowsWritten > 0;
}

export async function releaseJoin(database: Database, id: string): Promise<void> {
  await database.execute("UPDATE call_ins_callers SET claimed_ms = 0 WHERE id = ?", [id]);
}

/** Saves the join a caller got. False when their call was ended in the meantime. */
export async function keepJoin(database: Database, id: string, join: JoinDescriptor): Promise<boolean> {
  const { rowsWritten } = await database.execute("UPDATE call_ins_callers SET provider_id = ?, room_ref = ?, member_id = ?, join_json = ?, claimed_ms = 0 WHERE id = ? AND status = 'air'", [
    join.providerId,
    join.roomRef,
    join.memberId ?? null,
    JSON.stringify(join),
    id,
  ]);
  return rowsWritten > 0;
}

export async function markEnded(database: Database, id: string): Promise<void> {
  await database.execute("UPDATE call_ins_callers SET status = 'ended' WHERE id = ?", [id]);
}
