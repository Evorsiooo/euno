import {
  foldText,
  searchText,
  tagKey,
  type Database,
  type LibraryStore,
  type NewTrack,
  type SqlParam,
  type SqlStatement,
  type Track,
  type TrackEdit,
  type TrackQuery,
  type UnusedObject,
} from "../../contracts";

interface TrackRow extends Record<string, unknown> {
  readonly id: string;
  readonly stored_object_id: string;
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
  readonly created_at_utc_ms: number;
  readonly blocked: number;
}

const COLUMNS =
  "id, stored_object_id, title, artist, album, artist_key, album_key, duration_ms, bpm, energy, camelot_key, integrated_lufs, cue_start_ms, cue_intro_ms, cue_outro_ms, cue_end_ms, is_jingle, allow_loop_mix, created_at_utc_ms, beat_offset_ms";
/** A new track is always on the air, so only reads name this one. */
const READ_COLUMNS = `${COLUMNS}, blocked`;

function toTrack(row: TrackRow): Track {
  return {
    id: row.id,
    storedObjectId: row.stored_object_id,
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
    cues: {
      startMs: row.cue_start_ms,
      introMs: row.cue_intro_ms,
      outroMs: row.cue_outro_ms,
      endMs: row.cue_end_ms,
    },
    isJingle: row.is_jingle === 1,
    allowLoopMix: row.allow_loop_mix === 1,
    createdAtUtcMs: row.created_at_utc_ms,
    ...(row.blocked === 1 ? { blocked: true } : {}),
  };
}

/** Makes a search term safe inside LIKE: the characters LIKE treats as patterns match themselves. */
function likePattern(term: string): string {
  return `%${foldText(term).replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
}

const placeholders = (count: number): string => Array.from({ length: count }, () => "?").join(", ");

/**
 * The statement that adds one track, only while its audio is still in the inventory. Shared with `finalize`, which adds
 * it in the same step as the stored object.
 */
export function trackInsert(track: NewTrack): SqlStatement {
  return {
    sql: `INSERT INTO tracks (${COLUMNS}, search_text) SELECT ${placeholders(21)} WHERE EXISTS (SELECT 1 FROM stored_objects WHERE id = ?)`,
    params: [
      track.id,
      track.storedObjectId,
      track.title,
      track.artist,
      track.album,
      tagKey(track.artist),
      tagKey(track.album),
      track.durationMs,
      track.bpm,
      track.energy,
      track.camelotKey,
      track.integratedLufs,
      track.cues.startMs,
      track.cues.introMs,
      track.cues.outroMs,
      track.cues.endMs,
      track.isJingle ? 1 : 0,
      track.allowLoopMix ? 1 : 0,
      Math.trunc(track.createdAtUtcMs),
      track.beatOffsetMs,
      searchText(track.title, track.artist, track.album),
      track.storedObjectId,
    ],
  };
}

/** The track library in the app's own database (`tracks` table). */
/** D1 takes at most 100 bound values in one query. */
const MAX_VALUES = 90;

export class SqlLibraryStore implements LibraryStore {
  constructor(private readonly db: Database) {}

  async add(track: NewTrack): Promise<void> {
    const statement = trackInsert(track);
    await this.db.execute(statement.sql, statement.params);
  }

  async get(id: string): Promise<Track | null> {
    const result = await this.db.query<TrackRow>(`SELECT ${READ_COLUMNS} FROM tracks WHERE id = ?`, [id]);
    const row = result.rows[0];
    return row === undefined ? null : toTrack(row);
  }

  /** What a module may know about these tracks; one that is gone is absent. */
  async brief(ids: readonly string[]): Promise<ReadonlyMap<string, { title: string; artist: string; album: string; blocked: boolean }>> {
    const found = new Map<string, { title: string; artist: string; album: string; blocked: boolean }>();
    for (let from = 0; from < ids.length; from += 90) {
      const part = ids.slice(from, from + 90);
      const { rows } = await this.db.query<{ id: string; title: string; artist: string; album: string; blocked: number }>(
        `SELECT id, title, artist, album, blocked FROM tracks WHERE id IN (${part.map(() => "?").join(", ")})`,
        part,
      );
      for (const row of rows) found.set(row.id, { title: row.title, artist: row.artist, album: row.album, blocked: row.blocked !== 0 });
    }
    return found;
  }

  /** False when there is no such track. */
  async setBlocked(id: string, blocked: boolean): Promise<boolean> {
    if ((await this.get(id)) === null) return false;
    await this.db.execute("UPDATE tracks SET blocked = ? WHERE id = ?", [blocked ? 1 : 0, id]);
    return true;
  }

  async audioOf(id: string): Promise<{ readonly targetId: string; readonly objectKey: string } | null> {
    const result = await this.db.query<{ target_id: string; object_key: string }>(
      "SELECT o.target_id, o.object_key FROM tracks t JOIN stored_objects o ON o.id = t.stored_object_id WHERE t.id = ?",
      [id],
    );
    const row = result.rows[0];
    return row === undefined ? null : { targetId: row.target_id, objectKey: row.object_key };
  }

  /**
   * Where the audio of each of these tracks is, in as few queries as the database's limit on values allows. A track taken
   * off the air has none, so the studio and replays cannot play it.
   */
  async audioOfMany(ids: readonly string[]): Promise<ReadonlyMap<string, { readonly targetId: string; readonly objectKey: string }>> {
    const found = new Map<string, { readonly targetId: string; readonly objectKey: string }>();
    for (let from = 0; from < ids.length; from += MAX_VALUES) {
      const part = ids.slice(from, from + MAX_VALUES);
      const result = await this.db.query<{ id: string; target_id: string; object_key: string }>(
        `SELECT t.id, o.target_id, o.object_key FROM tracks t JOIN stored_objects o ON o.id = t.stored_object_id WHERE t.id IN (${part.map(() => "?").join(", ")}) AND t.blocked = 0`,
        part,
      );
      for (const row of result.rows) found.set(row.id, { targetId: row.target_id, objectKey: row.object_key });
    }
    return found;
  }

  async list(query: TrackQuery): Promise<readonly Track[]> {
    const where: string[] = [];
    const params: SqlParam[] = [];
    if (query.search !== undefined && query.search.length > 0) {
      const pattern = likePattern(query.search);
      where.push("search_text LIKE ? ESCAPE '\\'");
      params.push(pattern);
    }
    if (query.jingle !== undefined) {
      where.push("is_jingle = ?");
      params.push(query.jingle ? 1 : 0);
    }
    if (query.onAirOnly === true) where.push("blocked = 0");
    if (query.after !== undefined) {
      where.push("(created_at_utc_ms < ? OR (created_at_utc_ms = ? AND id < ?))");
      params.push(query.after.createdAtUtcMs, query.after.createdAtUtcMs, query.after.id);
    }
    const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`;
    const result = await this.db.query<TrackRow>(`SELECT ${READ_COLUMNS} FROM tracks ${clause} ORDER BY created_at_utc_ms DESC, id DESC LIMIT ?`, [
      ...params,
      Math.trunc(query.limit),
    ]);
    return result.rows.map(toTrack);
  }

  async edit(id: string, edit: TrackEdit): Promise<boolean> {
    const result = await this.db.execute(
      "UPDATE tracks SET title = ?, artist = ?, album = ?, artist_key = ?, album_key = ?, cue_start_ms = ?, cue_intro_ms = ?, cue_outro_ms = ?, cue_end_ms = ?, is_jingle = ?, allow_loop_mix = ?, search_text = ? WHERE id = ?",
      [
        edit.title,
        edit.artist,
        edit.album,
        tagKey(edit.artist),
        tagKey(edit.album),
        edit.cues.startMs,
        edit.cues.introMs,
        edit.cues.outroMs,
        edit.cues.endMs,
        edit.isJingle ? 1 : 0,
        edit.allowLoopMix ? 1 : 0,
        searchText(edit.title, edit.artist, edit.album),
        id,
      ],
    );
    return result.rowsWritten > 0;
  }

  async remove(ids: readonly string[], nowUtcMs: number, retryAtUtcMs: number): Promise<readonly UnusedObject[]> {
    const found: UnusedObject[] = [];
    for (let from = 0; from < ids.length; from += MAX_VALUES) found.push(...(await this.removePart(ids.slice(from, from + MAX_VALUES), nowUtcMs, retryAtUtcMs)));
    return found;
  }

  private async removePart(ids: readonly string[], nowUtcMs: number, retryAtUtcMs: number): Promise<readonly UnusedObject[]> {
    const marks = placeholders(ids.length);
    const used = await this.db.query<{ stored_object_id: string }>(`SELECT DISTINCT stored_object_id FROM tracks WHERE id IN (${marks})`, ids);
    const objectIds = used.rows.map((row) => row.stored_object_id);
    const objects = placeholders(objectIds.length);
    const unused = `id IN (${objects}) AND NOT EXISTS (SELECT 1 FROM tracks WHERE tracks.stored_object_id = stored_objects.id)`;
    // A deleted track leaves every playlist; the rows go in the same unit, so this does not depend on foreign keys being enforced.
    await this.db.batch([
      { sql: `DELETE FROM playlist_tracks WHERE track_id IN (${marks})`, params: ids },
      { sql: `DELETE FROM tracks WHERE id IN (${marks})`, params: ids },
      ...(objectIds.length === 0
        ? []
        : [
            {
              sql: `INSERT OR REPLACE INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms)
                SELECT id, target_id, object_key, bytes, content_type, '', ?, ? FROM stored_objects WHERE ${unused}`,
              params: [Math.trunc(retryAtUtcMs), Math.trunc(nowUtcMs), ...objectIds],
            },
            { sql: `DELETE FROM stored_objects WHERE ${unused}`, params: objectIds },
          ]),
    ]);
    if (objectIds.length === 0) return [];
    const gone = await this.db.query<{ id: string; target_id: string; object_key: string }>(
      `SELECT id, target_id, object_key FROM pending_uploads WHERE id IN (${objects})`,
      objectIds,
    );
    return gone.rows.map((row) => ({ storedObjectId: row.id, targetId: row.target_id, objectKey: row.object_key }));
  }

  async forgetObjects(storedObjectIds: readonly string[]): Promise<void> {
    for (let from = 0; from < storedObjectIds.length; from += MAX_VALUES) {
      const part = storedObjectIds.slice(from, from + MAX_VALUES);
      await this.db.execute(`DELETE FROM pending_uploads WHERE id IN (${placeholders(part.length)})`, part);
    }
  }

  async scheduled(ids: readonly string[], fromDate: string): Promise<ReadonlySet<string>> {
    const found = new Set<string>();
    for (let from = 0; from < ids.length; from += MAX_VALUES - 2) {
      const part = ids.slice(from, from + MAX_VALUES - 2);
      const result = await this.db.query<{ track_id: string }>(
        `SELECT DISTINCT pt.track_id FROM playlist_tracks pt JOIN shows s ON s.playlist_id = pt.playlist_id
          WHERE pt.track_id IN (${placeholders(part.length)})
          AND CASE WHEN s.repeat = 'none' THEN s.start_date >= ? ELSE s.until_date IS NULL OR s.until_date >= ? END`,
        [...part, fromDate, fromDate],
      );
      for (const row of result.rows) found.add(row.track_id);
    }
    return found;
  }
}
