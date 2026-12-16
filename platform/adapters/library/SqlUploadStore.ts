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
    }>(`SELECT id, target_id, object_key, content_hash_sha256 FROM stored_objects WHERE content_hash_sha256 IN (${hashes.map(() => "?").join(", ")})`, hashes);
    return result.rows.map((row) => ({
      storedObjectId: row.id,
      targetId: row.target_id,
      objectKey: row.object_key,
      hash: row.content_hash_sha256,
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

  async getPending(id: string): Promise<PendingUpload | null> {
    const result = await this.db.query<PendingRow>(
      "SELECT id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms FROM pending_uploads WHERE id = ?",
      [id],
    );
    const row = result.rows[0];
    return row === undefined
      ? null
      : {
          id: row.id,
          targetId: row.target_id,
          objectKey: row.object_key,
          expectedBytes: row.expected_bytes,
          contentType: row.content_type,
          createdByUserId: row.created_by_user_id,
          expiresAtUtcMs: row.expires_at_utc_ms,
          createdAtUtcMs: row.created_at_utc_ms,
        };
  }

  async commit(input: { readonly pendingId: string; readonly object: NewStoredObject | null; readonly track: NewTrack }): Promise<boolean> {
    if (input.object === null) {
      const found = await this.db.query("SELECT 1 AS present FROM stored_objects WHERE id = ?", [input.track.storedObjectId]);
      if (found.rows.length === 0) return false;
    }
    const { object } = input;
    await this.db.batch([
      ...(object === null
        ? []
        : [
            {
              sql: "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
              params: [object.id, object.targetId, object.objectKey, object.hash, object.bytes, object.contentType, Math.trunc(object.createdAtUtcMs)],
            },
          ]),
      trackInsert(input.track),
      {
        sql: "DELETE FROM pending_uploads WHERE id = ?",
        params: [input.pendingId],
      },
    ]);
    return true;
  }

  async dropPending(id: string): Promise<void> {
    await this.db.execute("DELETE FROM pending_uploads WHERE id = ?", [id]);
  }
}
