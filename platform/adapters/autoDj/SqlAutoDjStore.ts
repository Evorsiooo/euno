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
/** Also leaves out tracks that were taken off the air. */
const AUDIO = "JOIN stored_objects o ON o.id = t.stored_object_id AND t.blocked = 0";
/** Keeps one query below the bound-value limit: three values per playlist at most. */
const CURSOR_CHUNK = 30;
/** A library sample comes from this many places, so the same neighbours are not always picked together. */
const LIBRARY_SLICES = 4;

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
  constructor(
    private readonly db: Database,
    /** A random place in the id order. */
    private readonly pivot: () => string = () => crypto.randomUUID(),
  ) {}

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

  /**
   * Songs at a random place in each playlist's id order (ids are random, so the order is a fixed shuffle), wrapping
   * round to the start. Reads at most twice `perPlaylist` rows per playlist, however long the playlist is.
   */
  async sample(playlistIds: readonly string[], perPlaylist: number): Promise<readonly AutoDjTrackRow[]> {
    const rows: AutoDjTrackRow[] = [];
    for (let start = 0; start < playlistIds.length; start += CURSOR_CHUNK) {
      const chunk = playlistIds.slice(start, start + CURSOR_CHUNK);
      const take = Math.trunc(perPlaylist);
      const arm = (side: number, compare: string) => `SELECT c.playlist_id, pt.position, pt.track_id, ${side} AS side FROM c JOIN playlist_tracks pt ON pt.playlist_id = c.playlist_id
        AND pt.track_id IN (SELECT track_id FROM playlist_tracks WHERE playlist_id = c.playlist_id AND track_id ${compare} c.pivot ORDER BY track_id LIMIT ?)`;
      const result = await this.db.query<TrackSqlRow>(
        `WITH c(playlist_id, pivot) AS (VALUES ${chunk.map(() => "(?, ?)").join(", ")}),
          near AS (${arm(0, ">=")} UNION ALL ${arm(1, "<")})
          SELECT * FROM (SELECT near.playlist_id, near.position, ${TRACK}, ROW_NUMBER() OVER (PARTITION BY near.playlist_id ORDER BY near.side, near.track_id) AS pick
          FROM near JOIN tracks t ON t.id = near.track_id ${AUDIO}) WHERE pick <= ?`,
        [...chunk.flatMap((id) => [id, this.pivot()]), take, take, take],
      );
      rows.push(...result.rows.map(toRow));
    }
    return rows;
  }

  /** The next songs after each playlist's place, wrapping round. Reads at most twice `perPlaylist` rows per playlist. */
  async inOrder(cursors: readonly AutoDjCursor[], perPlaylist: number): Promise<readonly AutoDjTrackRow[]> {
    const rows: AutoDjTrackRow[] = [];
    // One query for many playlists: a free database plan caps the number of queries in a request.
    for (let start = 0; start < cursors.length; start += CURSOR_CHUNK) {
      const chunk = cursors.slice(start, start + CURSOR_CHUNK);
      const take = Math.trunc(perPlaylist);
      const result = await this.db.query<TrackSqlRow>(
        `WITH c(playlist_id, position, track_id) AS (VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")}),
          near AS (
            SELECT c.playlist_id, pt.position, pt.track_id, 0 AS side FROM c JOIN playlist_tracks pt ON pt.playlist_id = c.playlist_id
              AND pt.track_id IN (SELECT track_id FROM playlist_tracks WHERE playlist_id = c.playlist_id
                AND (position, track_id) > (COALESCE(c.position, -9223372036854775808), COALESCE(c.track_id, '')) ORDER BY position, track_id LIMIT ?)
            UNION ALL
            SELECT c.playlist_id, pt.position, pt.track_id, 1 AS side FROM c JOIN playlist_tracks pt ON pt.playlist_id = c.playlist_id
              AND pt.track_id IN (SELECT track_id FROM playlist_tracks WHERE playlist_id = c.playlist_id
                AND (position, track_id) <= (c.position, c.track_id) ORDER BY position, track_id LIMIT ?))
          SELECT * FROM (SELECT near.playlist_id, near.position, ${TRACK}, ROW_NUMBER() OVER (PARTITION BY near.playlist_id ORDER BY near.side, near.position, near.track_id) AS pick
          FROM near JOIN tracks t ON t.id = near.track_id ${AUDIO}) WHERE pick <= ?`,
        [...chunk.flatMap((cursor) => [cursor.playlistId, cursor.after?.position ?? null, cursor.after?.trackId ?? null]), take, take, take],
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

  /**
   * Songs from a few random places in the library's id order, so the rows read follow `limit`, not the library's
   * size (as long as most songs qualify). The places are read in one query, and a second one only when they came up
   * short: each query is a round trip to the database, and a listener is waiting.
   */
  async librarySample(limit: number): Promise<readonly AutoDjTrackRow[]> {
    const wanted = Math.trunc(limit);
    const slice = Math.max(1, Math.ceil(wanted / LIBRARY_SLICES));
    const found = new Map<string, AutoDjTrackRow>();
    const add = (rows: readonly AutoDjTrackRow[]) => rows.forEach((row) => found.set(row.id, row));
    add(await this.librarySlices(Array.from({ length: LIBRARY_SLICES }, () => this.pivot()), slice));
    // A place near the end of the order, or places that overlap (a small library): make up the number from the start.
    if (found.size < wanted) add(await this.librarySlices([""], wanted));
    return [...found.values()].slice(0, wanted);
  }

  /**
   * Up to `limit` songs from each place on, in the library's id order. The CROSS JOIN makes SQLite look each song up
   * in the few playlists by key instead of walking every playlist entry for every song.
   */
  private async librarySlices(pivots: readonly string[], limit: number): Promise<readonly AutoDjTrackRow[]> {
    const one = `SELECT * FROM (SELECT '' AS playlist_id, 0 AS position, ${TRACK} FROM tracks t ${AUDIO} WHERE t.id >= ? AND t.is_jingle = 0 AND NOT EXISTS (
        SELECT 1 FROM playlists p CROSS JOIN playlist_tracks pt ON pt.playlist_id = p.id AND pt.track_id = t.id
        WHERE p.enabled = 1 AND p.mode IN ('once_per_x_songs', 'once_per_x_minutes')
      ) ORDER BY t.id LIMIT ?)`;
    const result = await this.db.query<TrackSqlRow>(
      pivots.map(() => one).join(" UNION ALL "),
      pivots.flatMap((pivot) => [pivot, limit]),
    );
    return result.rows.map(toRow);
  }
}
