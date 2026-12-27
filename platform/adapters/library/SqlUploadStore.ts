import type { Database, KnownObject, NewStoredObject, NewTrack, PendingUpload, UploadStore } from "../../contracts";
import { trackInsert } from "./SqlLibraryStore";

interface PendingRow extends Record<string, unknown> {
  readonly id: string;
  readonly target_id: string;
  readonly object_key: string;
  readonly expected_bytes: number;
  readonly content_type: string;
  readonly created_by_user_id: string;
  readonly expires_at_utc_ms: number;
  readonly created_at_utc_ms: number;
}

const PENDING = "SELECT id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms FROM pending_uploads";

const pendingOf = (row: PendingRow): PendingUpload => ({
  id: row.id,
  targetId: row.target_id,
  objectKey: row.object_key,
  expectedBytes: row.expected_bytes,
  contentType: row.content_type,
  createdByUserId: row.created_by_user_id,
  expiresAtUtcMs: row.expires_at_utc_ms,
  createdAtUtcMs: row.created_at_utc_ms,
});

/** Upload reservations and stored audio in the app's own database (`pending_uploads`, `stored_objects`). */
export class SqlUploadStore implements UploadStore {
  constructor(private readonly db: Database) {}

  async findByHash(hashes: readonly string[]): Promise<readonly KnownObject[]> {
    if (hashes.length === 0) return [];
    const result = await this.db.query<{
      id: string;
      target_id: string;
      object_key: string;
      content_hash_sha256: string;
      track_id: string | null;
      trashed_track_id: string | null;
    }>(`SELECT id, target_id, object_key, content_hash_sha256, (SELECT t.id FROM tracks t WHERE t.stored_object_id = stored_objects.id ORDER BY t.created_at_utc_ms, t.id LIMIT 1) AS track_id, (SELECT x.id FROM track_trash x WHERE x.stored_object_id = stored_objects.id ORDER BY x.deleted_at_utc_ms DESC, x.id LIMIT 1) AS trashed_track_id FROM stored_objects WHERE content_hash_sha256 IN (${hashes.map(() => "?").join(", ")})`, hashes);
    return result.rows.map((row) => ({
      storedObjectId: row.id,
      targetId: row.target_id,
      objectKey: row.object_key,
      hash: row.content_hash_sha256,
      trackId: row.track_id,
      trashedTrackId: row.trashed_track_id,
    }));
  }

  async addPending(pending: PendingUpload): Promise<void> {
    await this.db.execute(
      "INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        pending.id,
        pending.targetId,
        pending.objectKey,
        pending.expectedBytes,
        pending.contentType,
        pending.createdByUserId,
        pending.expiresAtUtcMs,
        pending.createdAtUtcMs,
      ],
    );
  }

  async addPendingWithin(pending: PendingUpload, limit: number): Promise<boolean> {
    // Counted and added in one statement, so requests sent together cannot all pass the count.
    const result = await this.db.execute(
      "INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM pending_uploads WHERE created_by_user_id = ?) < ?",
      [pending.id, pending.targetId, pending.objectKey, pending.expectedBytes, pending.contentType, pending.createdByUserId, pending.expiresAtUtcMs, pending.createdAtUtcMs, pending.createdByUserId, limit],
    );
    return result.rowsWritten > 0;
  }

  async getPending(id: string): Promise<PendingUpload | null> {
    const result = await this.db.query<PendingRow>(`${PENDING} WHERE id = ?`, [id]);
    const row = result.rows[0];
    return row === undefined ? null : pendingOf(row);
  }

  async listPending(createdByUserId: string): Promise<readonly PendingUpload[]> {
    const result = await this.db.query<PendingRow>(`${PENDING} WHERE created_by_user_id = ?`, [createdByUserId]);
    return result.rows.map(pendingOf);
  }

  async commit(input: { readonly pendingId: string; readonly object: NewStoredObject | null; readonly track: NewTrack }): Promise<boolean> {
    const { object, track } = input;
    const insert = trackInsert(track);
    const results = await this.db.batch([
      ...(object === null
        ? []
        : [
            {
              sql: "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
              params: [object.id, object.targetId, object.objectKey, object.hash, object.bytes, object.contentType, Math.trunc(object.createdAtUtcMs)],
            },
          ]),
      insert,
      // The reservation stays when no track was added, so the file can be tried again.
      { sql: "DELETE FROM pending_uploads WHERE id = ? AND EXISTS (SELECT 1 FROM tracks WHERE id = ?)", params: [input.pendingId, track.id] },
    ]);
    return (results[object === null ? 0 : 1]?.rowsWritten ?? 0) > 0;
  }

  async dropPending(id: string): Promise<void> {
    await this.db.execute("DELETE FROM pending_uploads WHERE id = ?", [id]);
  }
}
