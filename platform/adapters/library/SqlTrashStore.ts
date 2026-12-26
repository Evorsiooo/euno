import { type Database, type OldTrash, type Purged, type SqlParam, type TrashStore, type TrashedTrack, type UnusedObject } from "../../contracts";
import { MAX_VALUES, placeholders, TRASHED_COLUMNS } from "./SqlLibraryStore";

/** The song trash in the app's own database (`track_trash` table). */
export class SqlTrashStore implements TrashStore {
  constructor(private readonly db: Database) {}

  async add(ids: readonly string[], nowUtcMs: number): Promise<void> {
    const row = TRASHED_COLUMNS.map((column) => `'${column}', t.${column}`).join(", ");
    for (let from = 0; from < ids.length; from += MAX_VALUES) {
      const part = ids.slice(from, from + MAX_VALUES);
      const marks = placeholders(part.length);
      await this.db.batch([
        {
          sql: `INSERT OR REPLACE INTO track_trash (id, stored_object_id, track_json, playlists_json, deleted_at_utc_ms)
            SELECT t.id, t.stored_object_id, json_object(${row}),
              (SELECT json_group_array(json_object('playlist', p.playlist_id, 'position', p.position)) FROM playlist_tracks p WHERE p.track_id = t.id), ?
            FROM tracks t WHERE t.id IN (${marks})`,
          params: [Math.trunc(nowUtcMs), ...part],
        },
        // The rows go in the same unit, so this does not depend on foreign keys being enforced.
        { sql: `DELETE FROM playlist_tracks WHERE track_id IN (${marks})`, params: part },
        { sql: `DELETE FROM tracks WHERE id IN (${marks})`, params: part },
      ]);
    }
  }

  async restore(ids: readonly string[]): Promise<number> {
    const values = TRASHED_COLUMNS.map((column) => `json_extract(track_json, '$.${column}')`).join(", ");
    let restored = 0;
    for (let from = 0; from < ids.length; from += MAX_VALUES) {
      const part = ids.slice(from, from + MAX_VALUES);
      const marks = placeholders(part.length);
      const [added] = await this.db.batch([
        { sql: `INSERT OR IGNORE INTO tracks (${TRASHED_COLUMNS.join(", ")}) SELECT ${values} FROM track_trash WHERE id IN (${marks})`, params: part },
        {
          sql: `INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position)
            SELECT p.id, x.id, json_extract(j.value, '$.position') FROM track_trash x, json_each(x.playlists_json) j
              JOIN playlists p ON p.id = json_extract(j.value, '$.playlist')
            WHERE x.id IN (${marks})`,
          params: part,
        },
        // Only what really came back: a row that could not be put back stays in the trash.
        { sql: `DELETE FROM track_trash WHERE id IN (${marks}) AND EXISTS (SELECT 1 FROM tracks WHERE tracks.id = track_trash.id)`, params: part },
      ]);
      restored += added?.rowsWritten ?? 0;
    }
    return restored;
  }

  async list(query: { readonly after?: { readonly deletedAtUtcMs: number; readonly id: string }; readonly limit: number }): Promise<readonly TrashedTrack[]> {
    const after = query.after;
    const where = after === undefined ? "" : "WHERE x.deleted_at_utc_ms < ? OR (x.deleted_at_utc_ms = ? AND x.id < ?)";
    const params: SqlParam[] = after === undefined ? [] : [after.deletedAtUtcMs, after.deletedAtUtcMs, after.id];
    const result = await this.db.query<{ id: string; title: string; artist: string; duration_ms: number; bytes: number | null; deleted_at_utc_ms: number }>(
      `SELECT x.id, json_extract(x.track_json, '$.title') AS title, json_extract(x.track_json, '$.artist') AS artist,
         json_extract(x.track_json, '$.duration_ms') AS duration_ms, o.bytes, x.deleted_at_utc_ms
       FROM track_trash x LEFT JOIN stored_objects o ON o.id = x.stored_object_id ${where}
       ORDER BY x.deleted_at_utc_ms DESC, x.id DESC LIMIT ?`,
      [...params, Math.trunc(query.limit)],
    );
    return result.rows.map((row) => ({ id: row.id, title: row.title, artist: row.artist, durationMs: row.duration_ms, bytes: row.bytes ?? 0, deletedAtUtcMs: row.deleted_at_utc_ms }));
  }

  async oldest(query: { readonly before?: number; readonly targetId?: string; readonly limit: number }): Promise<readonly OldTrash[]> {
    const where: string[] = [];
    const params: SqlParam[] = [];
    if (query.before !== undefined) {
      where.push("x.deleted_at_utc_ms < ?");
      params.push(Math.trunc(query.before));
    }
    if (query.targetId !== undefined) {
      // Only what would free space: audio a track in the library still uses stays.
      where.push("o.target_id = ? AND NOT EXISTS (SELECT 1 FROM tracks t WHERE t.stored_object_id = x.stored_object_id)");
      params.push(query.targetId);
    }
    const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`;
    const result = await this.db.query<{ id: string; stored_object_id: string; bytes: number | null }>(
      `SELECT x.id, x.stored_object_id, o.bytes FROM track_trash x LEFT JOIN stored_objects o ON o.id = x.stored_object_id ${clause}
       ORDER BY x.deleted_at_utc_ms, x.id LIMIT ?`,
      [...params, Math.trunc(query.limit)],
    );
    return result.rows.map((row) => ({ id: row.id, storedObjectId: row.stored_object_id, bytes: row.bytes ?? 0 }));
  }

  async count(): Promise<number> {
    const result = await this.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM track_trash");
    return result.rows[0]?.n ?? 0;
  }

  async bytesByTarget(): Promise<ReadonlyMap<string, number>> {
    const result = await this.db.query<{ target_id: string; total: number }>(
      `SELECT target_id, SUM(bytes) AS total FROM stored_objects o
       WHERE o.id IN (SELECT stored_object_id FROM track_trash) AND NOT EXISTS (SELECT 1 FROM tracks t WHERE t.stored_object_id = o.id)
       GROUP BY target_id`,
    );
    return new Map(result.rows.map((row) => [row.target_id, Number(row.total)]));
  }

  async purge(ids: readonly string[], nowUtcMs: number, retryAtUtcMs: number): Promise<Purged> {
    const trackIds: string[] = [];
    const unused: UnusedObject[] = [];
    for (let from = 0; from < ids.length; from += MAX_VALUES) {
      const part = await this.purgePart(ids.slice(from, from + MAX_VALUES), nowUtcMs, retryAtUtcMs);
      trackIds.push(...part.trackIds);
      unused.push(...part.unused);
    }
    return { trackIds, unused };
  }

  private async purgePart(ids: readonly string[], nowUtcMs: number, retryAtUtcMs: number): Promise<Purged> {
    const marks = placeholders(ids.length);
    const found = await this.db.query<{ id: string; stored_object_id: string }>(`SELECT id, stored_object_id FROM track_trash WHERE id IN (${marks})`, ids);
    if (found.rows.length === 0) return { trackIds: [], unused: [] };
    const objectIds = [...new Set(found.rows.map((row) => row.stored_object_id))];
    const objects = placeholders(objectIds.length);
    const noUse = `id IN (${objects}) AND NOT EXISTS (SELECT 1 FROM tracks WHERE tracks.stored_object_id = stored_objects.id)
      AND NOT EXISTS (SELECT 1 FROM track_trash WHERE track_trash.stored_object_id = stored_objects.id)`;
    await this.db.batch([
      { sql: `DELETE FROM track_trash WHERE id IN (${marks})`, params: ids },
      {
        sql: `INSERT OR REPLACE INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms)
          SELECT id, target_id, object_key, bytes, content_type, '', ?, ? FROM stored_objects WHERE ${noUse}`,
        params: [Math.trunc(retryAtUtcMs), Math.trunc(nowUtcMs), ...objectIds],
      },
      { sql: `DELETE FROM stored_objects WHERE ${noUse}`, params: objectIds },
    ]);
    // One restored in between is back in the library: it is not gone, and keeps its picture.
    const back = await this.db.query<{ id: string }>(`SELECT id FROM tracks WHERE id IN (${marks})`, ids);
    const restored = new Set(back.rows.map((row) => row.id));
    const gone = await this.db.query<{ id: string; target_id: string; object_key: string }>(`SELECT id, target_id, object_key FROM pending_uploads WHERE id IN (${objects})`, objectIds);
    return {
      trackIds: found.rows.map((row) => row.id).filter((id) => !restored.has(id)),
      unused: gone.rows.map((row) => ({ storedObjectId: row.id, targetId: row.target_id, objectKey: row.object_key })),
    };
  }

  async forgetObjects(storedObjectIds: readonly string[]): Promise<void> {
    for (let from = 0; from < storedObjectIds.length; from += MAX_VALUES) {
      const part = storedObjectIds.slice(from, from + MAX_VALUES);
      await this.db.execute(`DELETE FROM pending_uploads WHERE id IN (${placeholders(part.length)})`, part);
    }
  }
}
