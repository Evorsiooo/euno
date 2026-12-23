import type { Database, SqlStatement } from "../../../platform/contracts";

export const MIGRATIONS = [
  {
    tag: "requests/0001_create",
    sql: `CREATE TABLE requests_playlists (playlist_id TEXT PRIMARY KEY NOT NULL)
--> statement-breakpoint
CREATE TABLE requests_requests (
  id TEXT PRIMARY KEY NOT NULL,
  channel_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'removed')),
  at_utc_ms INTEGER NOT NULL
)
--> statement-breakpoint
CREATE INDEX requests_requests_waiting_idx ON requests_requests (channel_id, status, at_utc_ms)
--> statement-breakpoint
CREATE INDEX requests_requests_sender_idx ON requests_requests (sender, at_utc_ms)
--> statement-breakpoint
CREATE INDEX requests_requests_time_idx ON requests_requests (channel_id, at_utc_ms)`,
  },
] as const;

const MINUTE = 60_000;

export interface Rules {
  readonly visitorWaitMinutes: number;
  readonly betweenRequestsMinutes: number;
  readonly sameSongMinutes: number;
  readonly sameArtistMinutes: number;
  readonly maxWaiting: number;
  readonly waitingHours: number;
}

export type Song = { readonly id: string; readonly title: string; readonly artist: string };

/** A jingle by its own mark, or by sitting in a playlist in Jingle Mode (features.md). */
const NOT_JINGLE = `t.is_jingle = 0 AND NOT EXISTS (SELECT 1 FROM playlist_tracks j JOIN playlists p ON p.id = j.playlist_id WHERE j.track_id = t.id AND p.jingle_mode = 1)`;

/** A song in a playlist the admin opened. Jingles are never asked for. */
const OPEN = `${NOT_JINGLE} AND t.blocked = 0 AND EXISTS (SELECT 1 FROM playlist_tracks pt JOIN requests_playlists r ON r.playlist_id = pt.playlist_id WHERE pt.track_id = t.id)`;

export async function anyOpen(db: Database): Promise<boolean> {
  const { rows } = await db.query(`SELECT 1 AS found FROM requests_playlists r JOIN playlist_tracks pt ON pt.playlist_id = r.playlist_id JOIN tracks t ON t.id = pt.track_id WHERE ${NOT_JINGLE} AND t.blocked = 0 LIMIT 1`);
  return rows.length > 0;
}

/** One page of songs by title. `needle` is already folded the way `search_text` is. */
export async function openSongs(db: Database, needle: string, after: string | null, limit: number): Promise<readonly Song[]> {
  const like = `%${needle.replace(/[\\%_]/g, "\\$&")}%`;
  const { rows } = await db.query<Song>(
    `SELECT t.id, t.title, t.artist FROM tracks t
     WHERE ${OPEN} AND t.search_text LIKE ? ESCAPE '\\'
       AND (? IS NULL OR (t.title, t.id) > (SELECT title, id FROM tracks WHERE id = ?))
     ORDER BY t.title, t.id LIMIT ?`,
    [like, after, after, limit],
  );
  return rows;
}

export interface NewRequest {
  readonly id: string;
  readonly channelId: string;
  readonly trackId: string;
  readonly sender: string;
}

/**
 * The play history also holds what is planned ahead, so a song about to play cannot be asked for either. A repeat
 * time of 0 switches that check off.
 *
 * Saves a request when every rule allows it, and says whether it did. One statement holds all the rules, so two
 * requests at once cannot both slip through a waiting time.
 */
export async function addRequest(db: Database, request: NewRequest, rules: Rules, now: number): Promise<boolean> {
  const { id, channelId, trackId, sender } = request;
  const waitingSince = now - rules.waitingHours * 3_600_000;
  const { rowsWritten } = await db.execute(
    `INSERT INTO requests_requests (id, channel_id, track_id, sender, status, at_utc_ms)
     SELECT ?, ?, t.id, ?, 'waiting', ? FROM tracks t
     WHERE t.id = ? AND ${OPEN}
       AND NOT EXISTS (SELECT 1 FROM requests_requests WHERE sender = ? AND at_utc_ms > ?)
       AND NOT EXISTS (SELECT 1 FROM requests_requests WHERE channel_id = ? AND at_utc_ms > ?)
       AND NOT EXISTS (SELECT 1 FROM requests_requests WHERE channel_id = ? AND status = 'waiting' AND at_utc_ms > ? AND track_id = t.id)
       AND (SELECT COUNT(*) FROM requests_requests WHERE channel_id = ? AND status = 'waiting' AND at_utc_ms > ?) < ?
       AND (? = 0 OR NOT EXISTS (SELECT 1 FROM play_history WHERE channel_id = ? AND started_at_utc_ms > ? AND track_id = t.id))
       AND (? = 0 OR NOT EXISTS (SELECT 1 FROM play_history WHERE channel_id = ? AND started_at_utc_ms > ? AND t.artist <> '' AND lower(artist) = lower(t.artist)))`,
    [
      id, channelId, sender, now, trackId,
      sender, now - rules.visitorWaitMinutes * MINUTE,
      channelId, now - rules.betweenRequestsMinutes * MINUTE,
      channelId, waitingSince,
      channelId, waitingSince, rules.maxWaiting,
      rules.sameSongMinutes, channelId, now - rules.sameSongMinutes * MINUTE,
      rules.sameArtistMinutes, channelId, now - rules.sameArtistMinutes * MINUTE,
    ],
  );
  return rowsWritten > 0;
}

/** Seconds until the waiting times that refused a request are over, or null when waiting is not what is in the way. */
export async function secondsToWait(db: Database, request: NewRequest, rules: Rules, now: number): Promise<number | null> {
  const { channelId, trackId, sender } = request;
  const { rows } = await db.query<{ visitor: number | null; station: number | null; song: number | null; artist: number | null }>(
    `SELECT
       (SELECT MAX(at_utc_ms) FROM requests_requests WHERE sender = ?) AS visitor,
       (SELECT MAX(at_utc_ms) FROM requests_requests WHERE channel_id = ?) AS station,
       (SELECT MAX(started_at_utc_ms) FROM play_history WHERE channel_id = ? AND track_id = ?) AS song,
       (SELECT MAX(h.started_at_utc_ms) FROM play_history h JOIN tracks t ON t.id = ? WHERE h.channel_id = ? AND t.artist <> '' AND lower(h.artist) = lower(t.artist)) AS artist`,
    [sender, channelId, channelId, trackId, trackId, channelId],
  );
  const last = rows[0];
  if (last === undefined) return null;
  const until = (at: number | null, minutes: number): number => (at === null || minutes === 0 ? 0 : at + minutes * MINUTE - now);
  const wait = Math.max(
    until(last.visitor, rules.visitorWaitMinutes),
    until(last.station, rules.betweenRequestsMinutes),
    until(last.song, rules.sameSongMinutes),
    until(last.artist, rules.sameArtistMinutes),
  );
  return wait > 0 ? Math.ceil(wait / 1_000) : null;
}

/** Drops requests no rule looks at any more. Run when one is added: there is no timer. */
export async function forgetOld(db: Database, rules: Rules, now: number): Promise<void> {
  const keepMs = Math.max(rules.visitorWaitMinutes * MINUTE, rules.betweenRequestsMinutes * MINUTE, rules.waitingHours * 3_600_000);
  await db.execute("DELETE FROM requests_requests WHERE at_utc_ms <= ?", [now - keepMs]);
}

export type Waiting = Song & { readonly trackId: string; readonly atUtcMs: number };

/** Requests still waiting, oldest first. A song deleted from the Library leaves the list by itself. */
export async function waiting(db: Database, channelId: string, rules: Pick<Rules, "waitingHours" | "maxWaiting">, now: number): Promise<readonly Waiting[]> {
  const { rows } = await db.query<Waiting>(
    `SELECT q.id, q.track_id AS trackId, q.at_utc_ms AS atUtcMs, t.title, t.artist FROM requests_requests q JOIN tracks t ON t.id = q.track_id
     WHERE q.channel_id = ? AND q.status = 'waiting' AND t.blocked = 0 AND q.at_utc_ms > ? ORDER BY q.at_utc_ms, q.rowid LIMIT ?`,
    [channelId, now - rules.waitingHours * 3_600_000, rules.maxWaiting],
  );
  return rows;
}

/** Takes a waiting request, so only one of two presses (or two requests arriving together) acts on it. Returns its song. */
export async function claim(db: Database, id: string, to: "queued" | "removed"): Promise<{ readonly trackId: string; readonly channelId: string } | null> {
  const found = await db.query<{ trackId: string; channelId: string }>("SELECT track_id AS trackId, channel_id AS channelId FROM requests_requests WHERE id = ?", [id]);
  // A song taken off the air is never queued; its request can still be removed.
  const { rowsWritten } = await db.execute(
    `UPDATE requests_requests SET status = ? WHERE id = ? AND status = 'waiting'
       AND (? <> 'queued' OR EXISTS (SELECT 1 FROM tracks t WHERE t.id = requests_requests.track_id AND t.blocked = 0))`,
    [to, id, to],
  );
  return rowsWritten > 0 ? (found.rows[0] ?? null) : null;
}

/** Puts a claimed request back when its song could not be queued. */
export async function release(db: Database, id: string): Promise<void> {
  await db.execute("UPDATE requests_requests SET status = 'waiting' WHERE id = ?", [id]);
}

export type OpenPlaylist = { readonly id: string; readonly name: string; readonly open: boolean };

/** Open ones first, so a short list never hides one that is open. */
const LISTED = "FROM playlists p ORDER BY EXISTS (SELECT 1 FROM requests_playlists r WHERE r.playlist_id = p.id) DESC, p.name, p.id LIMIT ?";

export async function playlists(db: Database, limit: number): Promise<readonly OpenPlaylist[]> {
  const { rows } = await db.query<{ id: string; name: string; open: number }>(
    "SELECT p.id, p.name, EXISTS (SELECT 1 FROM requests_playlists r WHERE r.playlist_id = p.id) AS open " + LISTED,
    [limit],
  );
  return rows.map((row) => ({ id: row.id, name: row.name, open: row.open === 1 }));
}

/** Replaces the listed playlists in one batch, so a save is all or nothing. One that was not listed stays as it is. */
export async function saveOpenPlaylists(db: Database, ids: readonly string[], limit: number): Promise<void> {
  const statements: SqlStatement[] = [{ sql: "DELETE FROM requests_playlists WHERE playlist_id IN (SELECT p.id " + LISTED + ")", params: [limit] }];
  // Unknown ids are left out.
  if (ids.length > 0) statements.push({ sql: "INSERT OR IGNORE INTO requests_playlists (playlist_id) SELECT id FROM playlists WHERE id IN (SELECT value FROM json_each(?))", params: [JSON.stringify(ids)] });
  await db.batch(statements);
}
