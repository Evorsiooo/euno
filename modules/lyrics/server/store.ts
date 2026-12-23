import type { Database } from "../../../platform/contracts";
import type { LyricLine } from "../parse";
import type { LyricsQuery } from "../provider";

export const MIGRATIONS = [
  {
    tag: "lyrics/0001_create",
    sql: `CREATE TABLE lyrics_tracks (
  track_id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('file', 'lrclib', 'none', 'off')),
  lines_json TEXT NOT NULL,
  retry_at_utc_ms INTEGER NOT NULL
)`,
  },
] as const;

/** `file`: uploaded. `lrclib`: found there. `none`: looked for, not found. `off`: removed by an admin, not looked up. */
export type LyricsSource = "file" | "lrclib" | "none" | "off";
export interface StoredLyrics {
  readonly source: LyricsSource;
  readonly lines: readonly LyricLine[];
  readonly retryAtUtcMs: number;
}

export async function read(db: Database, trackId: string): Promise<StoredLyrics | null> {
  const { rows } = await db.query<{ source: LyricsSource; lines: string; retryAt: number }>(
    "SELECT source, lines_json AS lines, retry_at_utc_ms AS retryAt FROM lyrics_tracks WHERE track_id = ?",
    [trackId],
  );
  const row = rows[0];
  return row === undefined ? null : { source: row.source, lines: JSON.parse(row.lines) as readonly LyricLine[], retryAtUtcMs: row.retryAt };
}

/** Whether listeners may see this track's words: a taken-down song keeps them stored but never hands them out. */
export async function onAir(db: Database, trackId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 AS found FROM tracks t WHERE t.id = ? AND t.is_jingle = 0 AND t.blocked = 0
     AND NOT EXISTS (SELECT 1 FROM playlist_tracks j JOIN playlists p ON p.id = j.playlist_id WHERE j.track_id = t.id AND p.jingle_mode = 1)`,
    [trackId],
  );
  return rows.length > 0;
}

/** A song that can have words: in the Library and not a jingle. */
export async function song(db: Database, trackId: string): Promise<LyricsQuery | null> {
  const { rows } = await db.query<{ title: string; artist: string; album: string; durationMs: number }>(
    "SELECT title, artist, album, duration_ms AS durationMs FROM tracks WHERE id = ? AND is_jingle = 0",
    [trackId],
  );
  const row = rows[0];
  return row === undefined ? null : { title: row.title, artist: row.artist, album: row.album, durationSeconds: Math.round(row.durationMs / 1_000) };
}

/**
 * Takes the lookup of one track, so listeners arriving together cause one question to the lyrics source.
 * False when somebody else has it or it is not due. An uploaded or removed entry is never taken.
 */
export async function claimLookup(db: Database, trackId: string, nowUtcMs: number, untilUtcMs: number): Promise<boolean> {
  const { rowsWritten } = await db.execute(
    `INSERT INTO lyrics_tracks (track_id, source, lines_json, retry_at_utc_ms) VALUES (?, 'none', '[]', ?)
     ON CONFLICT (track_id) DO UPDATE SET retry_at_utc_ms = excluded.retry_at_utc_ms WHERE source = 'none' AND retry_at_utc_ms <= ?`,
    [trackId, untilUtcMs, nowUtcMs],
  );
  return rowsWritten > 0;
}

/** Saves a lookup's answer. An upload or removal made while it ran wins. */
export async function saveLookup(db: Database, trackId: string, lines: readonly LyricLine[], retryAtUtcMs: number): Promise<void> {
  await db.execute("UPDATE lyrics_tracks SET source = ?, lines_json = ?, retry_at_utc_ms = ? WHERE track_id = ? AND source = 'none'", [
    lines.length > 0 ? "lrclib" : "none",
    JSON.stringify(lines),
    retryAtUtcMs,
    trackId,
  ]);
}

export async function save(db: Database, trackId: string, source: "file" | "off", lines: readonly LyricLine[]): Promise<void> {
  await db.execute(
    `INSERT INTO lyrics_tracks (track_id, source, lines_json, retry_at_utc_ms) VALUES (?, ?, ?, 0)
     ON CONFLICT (track_id) DO UPDATE SET source = excluded.source, lines_json = excluded.lines_json, retry_at_utc_ms = 0`,
    [trackId, source, JSON.stringify(lines)],
  );
}

export async function forget(db: Database, trackId: string): Promise<void> {
  await db.execute("DELETE FROM lyrics_tracks WHERE track_id = ?", [trackId]);
}
