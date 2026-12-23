import { batchInParts } from "../../db/batchInParts";
import { isPlaylistMode, type Database, type Playlist, type PlaylistDraft, type PlaylistStore, type PlaylistTrack } from "../../contracts";
import { parsePlayHours } from "./playHoursColumn";

interface PlaylistRow extends Record<string, unknown> {
  readonly id: string;
  readonly name: string;
  readonly mode: string;
  readonly interval_value: number | null;
  readonly weight: number;
  readonly jingle_mode: number;
  readonly enabled: number;
  readonly play_hours_json: string | null;
  readonly created_at_utc_ms: number;
  readonly track_count: number;
  readonly total_ms: number;
}

const OF_PLAYLIST = "FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = playlists.id";
const COUNT = `(SELECT COUNT(*) ${OF_PLAYLIST})`;
const TOTAL = `(SELECT COALESCE(SUM(t.duration_ms), 0) ${OF_PLAYLIST})`;
const COLUMNS = `id, name, mode, interval_value, weight, jingle_mode, enabled, play_hours_json, created_at_utc_ms, ${COUNT} AS track_count, ${TOTAL} AS total_ms`;

function toPlaylist(row: PlaylistRow): Playlist {
  return {
    id: row.id,
    name: row.name,
    // The table's own check keeps the mode in the list; "general" is only a guard against a hand-edited database.
    mode: isPlaylistMode(row.mode) ? row.mode : "general",
    interval: row.interval_value,
    weight: row.weight,
    jingleMode: row.jingle_mode === 1,
    enabled: row.enabled === 1,
    hours: parsePlayHours(row.play_hours_json),
    trackCount: row.track_count,
    totalDurationMs: row.total_ms,
    createdAtUtcMs: row.created_at_utc_ms,
  };
}

const NAME_CHUNK = 90;

const placeholders = (count: number): string => Array.from({ length: count }, () => "?").join(", ");

function isUniqueError(error: unknown): boolean {
  return error instanceof Error && /unique/i.test(error.message);
}

/** The playlists in the app's own database (`playlists` and `playlist_tracks`). */
export class SqlPlaylistStore implements PlaylistStore {
  constructor(private readonly db: Database) {}

  async list(limit: number): Promise<readonly Playlist[]> {
    const result = await this.db.query<PlaylistRow>(`SELECT ${COLUMNS} FROM playlists ORDER BY LOWER(name), id LIMIT ?`, [Math.trunc(limit)]);
    return result.rows.map(toPlaylist);
  }

  async count(): Promise<number> {
    const result = await this.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM playlists");
    return result.rows[0]?.n ?? 0;
  }

  async get(id: string): Promise<Playlist | null> {
    const result = await this.db.query<PlaylistRow>(`SELECT ${COLUMNS} FROM playlists WHERE id = ?`, [id]);
    const row = result.rows[0];
    return row === undefined ? null : toPlaylist(row);
  }

  private async fallbackTaken(exceptId: string): Promise<boolean> {
    const result = await this.db.query<{ id: string }>("SELECT id FROM playlists WHERE mode = 'fallback' AND id != ? LIMIT 1", [exceptId]);
    return result.rows.length > 0;
  }

  async create(id: string, draft: PlaylistDraft, nowUtcMs: number): Promise<"created" | "fallback_taken"> {
    if (draft.mode === "fallback" && (await this.fallbackTaken(id))) return "fallback_taken";
    try {
      await this.db.execute(
        "INSERT INTO playlists (id, name, mode, interval_value, weight, jingle_mode, enabled, play_hours_json, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id, draft.name, draft.mode, draft.interval, draft.weight, draft.jingleMode ? 1 : 0, draft.enabled ? 1 : 0, draft.hours == null ? null : JSON.stringify(draft.hours), Math.trunc(nowUtcMs)],
      );
    } catch (error) {
      // Two admins made a fallback at the same moment: the table's own rule let only one through.
      if (draft.mode === "fallback" && isUniqueError(error)) return "fallback_taken";
      throw error;
    }
    return "created";
  }

  async update(id: string, draft: PlaylistDraft): Promise<"done" | "not_found" | "fallback_taken"> {
    if (draft.mode === "fallback" && (await this.fallbackTaken(id))) return "fallback_taken";
    try {
      const hours = draft.hours === undefined ? [] : [draft.hours === null ? null : JSON.stringify(draft.hours)];
      const result = await this.db.execute(
        `UPDATE playlists SET name = ?, mode = ?, interval_value = ?, weight = ?, jingle_mode = ?, enabled = ?${hours.length === 0 ? "" : ", play_hours_json = ?"} WHERE id = ?`,
        [draft.name, draft.mode, draft.interval, draft.weight, draft.jingleMode ? 1 : 0, draft.enabled ? 1 : 0, ...hours, id],
      );
      return result.rowsWritten > 0 ? "done" : "not_found";
    } catch (error) {
      if (draft.mode === "fallback" && isUniqueError(error)) return "fallback_taken";
      throw error;
    }
  }

  async delete(id: string): Promise<boolean> {
    // The track list goes first and in the same unit, so the answer does not depend on the database enforcing foreign keys.
    const [, removed] = await this.db.batch([
      { sql: "DELETE FROM playlist_tracks WHERE playlist_id = ?", params: [id] },
      { sql: "DELETE FROM playlists WHERE id = ?", params: [id] },
    ]);
    return (removed?.rowsWritten ?? 0) > 0;
  }

  async tracks(id: string, page: { readonly after?: { readonly position: number; readonly trackId: string }; readonly limit: number }): Promise<readonly PlaylistTrack[]> {
    const after = page.after === undefined ? "" : "AND (pt.position > ? OR (pt.position = ? AND pt.track_id > ?))";
    const params = page.after === undefined ? [id] : [id, page.after.position, page.after.position, page.after.trackId];
    const result = await this.db.query<{ id: string; title: string; artist: string; album: string; duration_ms: number; is_jingle: number; position: number }>(
      `SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.is_jingle, pt.position FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = ? ${after} ORDER BY pt.position, pt.track_id LIMIT ?`,
      [...params, Math.trunc(page.limit)],
    );
    return result.rows.map((row) => ({ id: row.id, title: row.title, artist: row.artist, album: row.album, durationMs: row.duration_ms, isJingle: row.is_jingle === 1, position: row.position }));
  }

  async trackTotal(id: string): Promise<number> {
    const result = await this.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = ?", [id]);
    return result.rows[0]?.n ?? 0;
  }

  async addTracks(id: string, trackIds: readonly string[]): Promise<number> {
    if (trackIds.length === 0) return 0;
    // A long list may go in parts: adding the same tracks again only adds the missing ones.
    const results = await batchInParts(
      this.db,
      trackIds.map((trackId) => ({
        // One statement per track, so each one sees the positions the one before it took.
        sql: "INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position) SELECT ?, t.id, COALESCE((SELECT MAX(position) FROM playlist_tracks WHERE playlist_id = ?), 0) + 1 FROM tracks t WHERE t.id = ? AND EXISTS (SELECT 1 FROM playlists WHERE id = ?)",
        params: [id, id, trackId, id],
      })),
    );
    return results.reduce((sum, result) => sum + result.rowsWritten, 0);
  }

  async removeTracks(id: string, trackIds: readonly string[]): Promise<void> {
    if (trackIds.length === 0) return;
    await this.db.execute(`DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id IN (${placeholders(trackIds.length)})`, [id, ...trackIds]);
  }

  async moveTrack(id: string, trackId: string, direction: "up" | "down"): Promise<boolean> {
    const mine = await this.db.query<{ position: number }>("SELECT position FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?", [id, trackId]);
    const position = mine.rows[0]?.position;
    if (position === undefined) return false;
    const up = direction === "up";
    const neighbour = await this.db.query<{ track_id: string; position: number }>(
      `SELECT pt.track_id, pt.position FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = ? AND (pt.position ${up ? "<" : ">"} ? OR (pt.position = ? AND pt.track_id ${up ? "<" : ">"} ?)) ORDER BY pt.position ${up ? "DESC" : "ASC"}, pt.track_id ${up ? "DESC" : "ASC"} LIMIT 1`,
      [id, position, position, trackId],
    );
    const other = neighbour.rows[0];
    if (other === undefined) return false;
    // Equal positions (two admins added at once) would make a swap do nothing, so the pair is given two different ones.
    const [first, second] = other.position === position ? (up ? [position, position + 1] : [position + 1, position]) : [other.position, position];
    await this.db.batch([
      { sql: "UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?", params: [first, id, trackId] },
      { sql: "UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?", params: [second, id, other.track_id] },
    ]);
    return true;
  }

  async inJingleMode(trackId: string): Promise<boolean> {
    const result = await this.db.query<{ found: number }>("SELECT 1 AS found FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id WHERE pt.track_id = ? AND p.jingle_mode = 1 LIMIT 1", [trackId]);
    return result.rows.length > 0;
  }

  async namesForTracks(trackIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>> {
    const names = new Map<string, string[]>();
    // One query carries at most 90 values: the smallest supported database allows 100.
    for (let start = 0; start < trackIds.length; start += NAME_CHUNK) {
      const chunk = trackIds.slice(start, start + NAME_CHUNK);
      const result = await this.db.query<{ track_id: string; name: string }>(
        `SELECT pt.track_id, p.name FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id WHERE pt.track_id IN (${placeholders(chunk.length)}) ORDER BY LOWER(p.name), p.id`,
        chunk,
      );
      for (const row of result.rows) names.set(row.track_id, [...(names.get(row.track_id) ?? []), row.name]);
    }
    return names;
  }
}
