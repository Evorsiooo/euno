import type { Database, StorageTargetId } from "../../contracts";

/** Bytes of the files a storage target holds, without open upload reservations. */
export function createTargetStoredBytes(db: Database): (targetId: StorageTargetId) => Promise<number> {
  return async (targetId) => {
    const stored = await db.query<{ total: number | null }>("SELECT SUM(bytes) AS total FROM stored_objects WHERE target_id = ?", [targetId]);
    return Number(stored.rows[0]?.total ?? 0);
  };
}

/**
 * Bytes a storage target holds or has promised: stored objects plus open upload reservations,
 * counted from the app's own database (any host). Used to decide when uploads move to the next bucket.
 */
export function createTargetUsedBytes(db: Database): (targetId: StorageTargetId) => Promise<number> {
  return async (targetId) => {
    const [stored, pending] = await Promise.all([
      db.query<{ total: number | null }>("SELECT SUM(bytes) AS total FROM stored_objects WHERE target_id = ?", [targetId]),
      db.query<{ total: number | null }>("SELECT SUM(expected_bytes) AS total FROM pending_uploads WHERE target_id = ?", [targetId]),
    ]);
    return Number(stored.rows[0]?.total ?? 0) + Number(pending.rows[0]?.total ?? 0);
  };
}
