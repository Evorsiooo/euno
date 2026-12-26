import { batchInParts } from "../../db/batchInParts";
import type { Database, ImageStore, PictureObject, PictureOwnerKind } from "../../contracts";

interface ObjectRow extends Record<string, unknown> {
  readonly id: string;
  readonly target_id: string;
  readonly object_key: string;
}

const toObject = (row: ObjectRow): PictureObject => ({ storedObjectId: row.id, targetId: row.target_id, objectKey: row.object_key });

/** Pictures have their own key prefix, so audio is never picked up or removed here. */
const PICTURES = "o.object_key LIKE 'images/%'";
/** How many owners one query may name (one query carries at most 100 values on the smallest supported database). */
const CHUNK = 90;
/** Each file removed is a request to storage, and a host's free plan allows few per request. The rest wait for the next. */
const RELEASE = 20;

/** Picture ownership in the app's own database (`image_refs` over `stored_objects`). */
export class SqlImageStore implements ImageStore {
  constructor(private readonly db: Database) {}

  async findByHash(hash: string): Promise<PictureObject | null> {
    const found = await this.db.query<ObjectRow>(`SELECT o.id, o.target_id, o.object_key FROM stored_objects o WHERE o.content_hash_sha256 = ? AND ${PICTURES} LIMIT 1`, [hash]);
    const row = found.rows[0];
    return row === undefined ? null : toObject(row);
  }

  async attach(input: Parameters<ImageStore["attach"]>[0]): Promise<boolean> {
    const { object } = input;
    const insert =
      object === null
        ? []
        : [
            {
              sql: "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, 1, ?) ON CONFLICT(target_id, object_key) DO NOTHING",
              params: [object.id, object.targetId, object.objectKey, object.hash, object.bytes, object.contentType, object.createdAtUtcMs],
            },
          ];
    const results = await this.db.batch([
      ...insert,
      {
        sql: "INSERT OR REPLACE INTO image_refs (owner_kind, owner_id, stored_object_id, updated_at_utc_ms) SELECT ?, ?, id, ? FROM stored_objects WHERE id = ?",
        params: [input.ownerKind, input.ownerId, input.atUtcMs, input.storedObjectId],
      },
      ...(input.pendingId === null ? [] : [{ sql: "DELETE FROM pending_uploads WHERE id = ?", params: [input.pendingId] }]),
    ]);
    return (results[insert.length]?.rowsWritten ?? 0) > 0;
  }

  async detach(ownerKind: PictureOwnerKind, ownerIds: readonly string[]): Promise<void> {
    const parts = [];
    for (let start = 0; start < ownerIds.length; start += CHUNK) {
      const part = ownerIds.slice(start, start + CHUNK);
      parts.push({ sql: `DELETE FROM image_refs WHERE owner_kind = ? AND owner_id IN (${part.map(() => "?").join(", ")})`, params: [ownerKind, ...part] });
    }
    await batchInParts(this.db, parts);
  }

  async forOwners(ownerKind: PictureOwnerKind, ownerIds: readonly string[]): Promise<ReadonlyMap<string, PictureObject>> {
    const found = new Map<string, PictureObject>();
    const ids = [...new Set(ownerIds)];
    for (let start = 0; start < ids.length; start += CHUNK) {
      const part = ids.slice(start, start + CHUNK);
      const result = await this.db.query<ObjectRow & { readonly owner_id: string }>(
        `SELECT r.owner_id, o.id, o.target_id, o.object_key FROM image_refs r JOIN stored_objects o ON o.id = r.stored_object_id WHERE r.owner_kind = ? AND r.owner_id IN (${part.map(() => "?").join(", ")})`,
        [ownerKind, ...part],
      );
      for (const row of result.rows) found.set(row.owner_id, toObject(row));
    }
    return found;
  }

  async releaseUnused(): Promise<readonly PictureObject[]> {
    const unused = `${PICTURES} AND NOT EXISTS (SELECT 1 FROM image_refs r WHERE r.stored_object_id = o.id)`;
    const found = await this.db.query<ObjectRow>(`SELECT o.id, o.target_id, o.object_key FROM stored_objects o WHERE ${unused} LIMIT ${RELEASE}`);
    if (found.rows.length === 0) return [];
    // Checked again in the delete: a picture attached in the meantime keeps its row, and so its file.
    const marks = found.rows.map(() => "?").join(", ");
    const ids = found.rows.map((row) => row.id);
    await this.db.execute(`DELETE FROM stored_objects AS o WHERE o.id IN (${marks}) AND ${unused}`, ids);
    const kept = await this.db.query<{ id: string }>(`SELECT id FROM stored_objects WHERE id IN (${marks})`, ids);
    const still = new Set(kept.rows.map((row) => row.id));
    return found.rows.filter((row) => !still.has(row.id)).map(toObject);
  }
}
