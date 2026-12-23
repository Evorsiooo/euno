import { isPlaylistMode, type AutoDjCursor, type AutoDjPlaylist, type AutoDjStore, type AutoDjTrackRow, type Database } from "../../contracts";
import { parsePlayHours } from "../playlists/playHoursColumn";

interface TrackSqlRow extends Record<string, unknown> {
  readonly playlist_id: string;
  readonly position: number;
  readonly id: string;
  readonly target_id: string;
  readonly object_key: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly artist_key: string;
  readonly album_key: string;
  readonly duration_ms: number;
  readonly bpm: number | null;
  readonly energy: number | null;
  readonly camelot_key: string | null;
  readonly beat_offset_ms: number | null;
  readonly integrated_lufs: number | null;
  readonly cue_start_ms: number | null;
  readonly cue_intro_ms: number | null;
  readonly cue_outro_ms: number | null;
  readonly cue_end_ms: number | null;
  readonly is_jingle: number;
  readonly allow_loop_mix: number;
}

const TRACK =
  "t.id, o.target_id, o.object_key, t.title, t.artist, t.album, t.artist_key, t.album_key, t.duration_ms, t.bpm, t.energy, t.camelot_key, t.integrated_lufs, t.cue_start_ms, t.cue_intro_ms, t.cue_outro_ms, t.cue_end_ms, t.is_jingle, t.allow_loop_mix, t.beat_offset_ms";
const AUDIO = "JOIN stored_objects o ON o.id = t.stored_object_id";
/** Below the bound-value limit of a single query. */
const CHUNK = 90;
/** Three bound values each. */
const CURSOR_CHUNK = 30;

function toRow(row: TrackSqlRow): AutoDjTrackRow {
  return {
    playlistId: row.playlist_id,
    position: row.position,
    id: row.id,
    targetId: row.target_id,
    objectKey: row.object_key,
    title: row.title,
    artist: row.artist,
    album: row.album,
    artistKey: row.artist_key,
    albumKey: row.album_key,
    durationMs: row.duration_ms,
    bpm: row.bpm,
    energy: row.energy,
    camelotKey: row.camelot_key,
    beatOffsetMs: row.beat_offset_ms,
    integratedLufs: row.integrated_lufs,
    cues: { startMs: row.cue_start_ms, introMs: row.cue_intro_ms, outroMs: row.cue_outro_ms, endMs: row.cue_end_ms },
    isJingle: row.is_jingle === 1,
    allowLoopMix: row.allow_loop_mix === 1,
  };
}

/** The Auto-DJ's timeline and library reads in the app's own database. */
export class SqlAutoDjStore implements AutoDjStore {
  constructor(private readonly db: Database) {}

  async read(channelId: string) {
    const result = await this.db.query<{ revision: number; state_json: string }>("SELECT revision, state_json FROM auto_dj_state WHERE channel_id = ?", [channelId]);
    const row = result.rows[0];
    return row === undefined ? { revision: 0, stateJson: null } : { revision: row.revision, stateJson: row.state_json };
  }

  async save(channelId: string, stateJson: string, expectedRevision: number, nowUtcMs: number): Promise<boolean> {
    const now = Math.trunc(nowUtcMs);
    const result = expectedRevision === 0
      ? await this.db.execute("INSERT INTO auto_dj_state (channel_id, revision, state_json, updated_at_utc_ms) VALUES (?, 1, ?, ?) ON CONFLICT (channel_id) DO NOTHING", [channelId, stateJson, now])
      : await this.db.execute("UPDATE auto_dj_state SET revision = revision + 1, state_json = ?, updated_at_utc_ms = ? WHERE channel_id = ? AND revision = ?", [stateJson, now, channelId, expectedRevision]);
    return result.rowsWritten > 0;
  }

  /** Channels that have a timeline. */
  async channels(): Promise<readonly string[]> {
    const result = await this.db.query<{ channel_id: string }>("SELECT channel_id FROM auto_dj_state");
    return result.rows.map((row) => row.channel_id);
  }

  async channelExists(channelId: string): Promise<boolean> {
    const result = await this.db.query("SELECT 1 AS found FROM channels WHERE id = ?", [channelId]);
    return result.rows.length > 0;
  }

  async playlists(limit: number): Promise<readonly AutoDjPlaylist[]> {
    const result = await this.db.query<{ id: string; mode: string; interval_value: number | null; weight: number; jingle_mode: number; play_hours_json: string | null }>(
      "SELECT id, mode, interval_value, weight, jingle_mode, play_hours_json FROM playlists p WHERE enabled = 1 AND EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlist_id = p.id) ORDER BY created_at_utc_ms, id LIMIT ?",
      [Math.trunc(limit)],
    );
    return result.rows.map((row) => ({
      id: row.id,
      mode: isPlaylistMode(row.mode) ? row.mode : "general",
      interval: row.interval_value,
      weight: row.weight,
      jingleMode: row.jingle_mode === 1,
      hours: parsePlayHours(row.play_hours_json),
    }));
  }

  async sample(playlistIds: readonly string[], perPlaylist: number): Promise<readonly AutoDjTrackRow[]> {
    const rows: AutoDjTrackRow[] = [];
    for (let start = 0; start < playlistIds.length; start += CHUNK) {
      const ids = playlistIds.slice(start, start + CHUNK);
      const marks = ids.map(() => "?").join(", ");
      const result = await this.db.query<TrackSqlRow>(
        `SELECT * FROM (SELECT pt.playlist_id, pt.position, ${TRACK}, ROW_NUMBER() OVER (PARTITION BY pt.playlist_id ORDER BY RANDOM()) AS pick
          FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id ${AUDIO} WHERE pt.playlist_id IN (${marks})) WHERE pick <= ?`,
        [...ids, Math.trunc(perPlaylist)],
      );
      rows.push(...result.rows.map(toRow));
    }
    return rows;
  }

  async inOrder(cursors: readonly AutoDjCursor[], perPlaylist: number): Promise<readonly AutoDjTrackRow[]> {
    const rows: AutoDjTrackRow[] = [];
    // One query for many playlists: a free database plan caps the number of queries in a request.
    for (let start = 0; start < cursors.length; start += CURSOR_CHUNK) {
      const chunk = cursors.slice(start, start + CURSOR_CHUNK);
      const result = await this.db.query<TrackSqlRow>(
        `WITH c(playlist_id, position, track_id) AS (VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")})
          SELECT * FROM (SELECT pt.playlist_id, pt.position, ${TRACK}, ROW_NUMBER() OVER (PARTITION BY pt.playlist_id
            ORDER BY CASE WHEN c.position IS NULL OR pt.position > c.position OR (pt.position = c.position AND pt.track_id > c.track_id) THEN 0 ELSE 1 END, pt.position, pt.track_id) AS pick
          FROM c JOIN playlist_tracks pt ON pt.playlist_id = c.playlist_id JOIN tracks t ON t.id = pt.track_id ${AUDIO}) WHERE pick <= ?`,
        [...chunk.flatMap((cursor) => [cursor.playlistId, cursor.after?.position ?? null, cursor.after?.trackId ?? null]), Math.trunc(perPlaylist)],
      );
      rows.push(...result.rows.map(toRow));
    }
    return rows;
  }

  async track(id: string): Promise<AutoDjTrackRow | null> {
    const result = await this.db.query<TrackSqlRow & { readonly unnamed: number }>(
      `SELECT '' AS playlist_id, 0 AS position, ${TRACK}, EXISTS (SELECT 1 FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id
        WHERE pt.track_id = t.id AND p.enabled = 1 AND p.jingle_mode = 1) AS unnamed FROM tracks t ${AUDIO} WHERE t.id = ?`,
      [id],
    );
    const row = result.rows[0];
    // A track of a Jingle Mode playlist stays unnamed when a DJ queues it, as it does in rotation.
    return row === undefined ? null : toRow({ ...row, is_jingle: row.is_jingle === 1 || row.unnamed === 1 ? 1 : 0 });
  }

  async librarySample(limit: number): Promise<readonly AutoDjTrackRow[]> {
    const result = await this.db.query<TrackSqlRow>(
      `SELECT '' AS playlist_id, 0 AS position, ${TRACK} FROM tracks t ${AUDIO} WHERE t.is_jingle = 0 AND NOT EXISTS (
        SELECT 1 FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id
        WHERE pt.track_id = t.id AND p.enabled = 1 AND p.mode IN ('once_per_x_songs', 'once_per_x_minutes')
      ) ORDER BY RANDOM() LIMIT ?`,
      [Math.trunc(limit)],
    );
    return result.rows.map(toRow);
  }
}
