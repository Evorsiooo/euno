import { isPlaylistMode, type AutoDjPlaylist, type AutoDjStore, type AutoDjTrackRow, type Database, type SqlParam } from "../../contracts";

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
  readonly integrated_lufs: number | null;
  readonly cue_start_ms: number | null;
  readonly cue_intro_ms: number | null;
  readonly cue_outro_ms: number | null;
  readonly cue_end_ms: number | null;
  readonly is_jingle: number;
  readonly allow_loop_mix: number;
}

const TRACK =
  "t.id, o.target_id, o.object_key, t.title, t.artist, t.album, t.artist_key, t.album_key, t.duration_ms, t.bpm, t.energy, t.camelot_key, t.integrated_lufs, t.cue_start_ms, t.cue_intro_ms, t.cue_outro_ms, t.cue_end_ms, t.is_jingle, t.allow_loop_mix";
const AUDIO = "JOIN stored_objects o ON o.id = t.stored_object_id";
/** Below the bound-value limit of a single query. */
const CHUNK = 90;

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

  async channelExists(channelId: string): Promise<boolean> {
    const result = await this.db.query("SELECT 1 AS found FROM channels WHERE id = ?", [channelId]);
    return result.rows.length > 0;
  }

  async playlists(limit: number): Promise<readonly AutoDjPlaylist[]> {
    const result = await this.db.query<{ id: string; mode: string; interval_value: number | null; weight: number; jingle_mode: number }>(
      "SELECT id, mode, interval_value, weight, jingle_mode FROM playlists p WHERE enabled = 1 AND EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlist_id = p.id) ORDER BY created_at_utc_ms, id LIMIT ?",
      [Math.trunc(limit)],
    );
    return result.rows.map((row) => ({
      id: row.id,
      mode: isPlaylistMode(row.mode) ? row.mode : "general",
      interval: row.interval_value,
      weight: row.weight,
      jingleMode: row.jingle_mode === 1,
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

  async inOrder(playlistId: string, after: { readonly position: number; readonly trackId: string } | null, limit: number): Promise<readonly AutoDjTrackRow[]> {
    const select = `SELECT pt.playlist_id, pt.position, ${TRACK} FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id ${AUDIO} WHERE pt.playlist_id = ?`;
    const read = async (where: string, params: readonly SqlParam[], count: number) => {
      const result = await this.db.query<TrackSqlRow>(`${select} ${where} ORDER BY pt.position, pt.track_id LIMIT ?`, [playlistId, ...params, Math.trunc(count)]);
      return result.rows.map(toRow);
    };
    if (after === null) return read("", [], limit);
    const rest = await read("AND (pt.position > ? OR (pt.position = ? AND pt.track_id > ?))", [after.position, after.position, after.trackId], limit);
    if (rest.length >= limit) return rest;
    const top = await read("AND (pt.position < ? OR (pt.position = ? AND pt.track_id <= ?))", [after.position, after.position, after.trackId], limit - rest.length);
    return [...rest, ...top];
  }

  async librarySample(limit: number): Promise<readonly AutoDjTrackRow[]> {
    const result = await this.db.query<TrackSqlRow>(`SELECT '' AS playlist_id, 0 AS position, ${TRACK} FROM tracks t ${AUDIO} ORDER BY RANDOM() LIMIT ?`, [Math.trunc(limit)]);
    return result.rows.map(toRow);
  }
}
