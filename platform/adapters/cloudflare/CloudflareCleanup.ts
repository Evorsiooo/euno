import type {
  CleanupSweepResult,
  Database,
  ObjectStorage,
  ScheduledCleanup,
} from "../../contracts";

const DEFAULT_SWEEP_BATCH_SIZE = 100;
const DEFAULT_EXPIRY_GRACE_MS = 5_000;
const MAX_SQL_IN_PARAMS = 50;

interface ExpiredUploadRow extends Record<string, unknown> {
  readonly id: string;
  readonly target_id: string;
  readonly object_key: string;
  readonly expires_at_utc_ms: number;
  readonly is_committed: number;
}

interface SweepCursor {
  readonly expiresAtUtcMs: number;
  readonly id: string;
}

/** Configuration options for `CloudflareCleanup`. */
export interface CloudflareCleanupOptions {
  readonly db: Database;
  readonly storage: ObjectStorage;
  /** Maximum expired `pending_uploads` rows processed per chunk (defaults to `100`). */
  readonly batchSize?: number;
  /** Grace period (ms) subtracted from `nowUtcMs` before sweeping `pending_uploads` (defaults to `5_000`). */
  readonly expiryGraceMs?: number;
}

/**
 * Scheduled orphan and stale-lease sweeper implementing `ScheduledCleanup` (ADR 0002, ADR 0003).
 *
 * Deletes orphaned objects from `ObjectStorage` before removing their `pending_uploads`
 * reservations (skipping storage deletion if a `stored_objects` record already references
 * `(target_id, object_key)`), and purges expired `channel_leases` rows.
 */
export class CloudflareCleanup implements ScheduledCleanup {
  private readonly db: Database;
  private readonly storage: ObjectStorage;
  private readonly batchSize: number;
  private readonly expiryGraceMs: number;

  constructor(options: CloudflareCleanupOptions) {
    if (!options.db || !options.storage) {
      throw new Error("CloudflareCleanup requires db and storage dependencies");
    }
    const batchSize = options.batchSize ?? DEFAULT_SWEEP_BATCH_SIZE;
    if (!Number.isInteger(batchSize) || batchSize < 1) {
      throw new RangeError("CloudflareCleanup batchSize must be an integer >= 1");
    }
    const expiryGraceMs = options.expiryGraceMs ?? DEFAULT_EXPIRY_GRACE_MS;
    if (!Number.isInteger(expiryGraceMs) || expiryGraceMs < 0) {
      throw new RangeError("CloudflareCleanup expiryGraceMs must be an integer >= 0");
    }
    this.db = options.db;
    this.storage = options.storage;
    this.batchSize = batchSize;
    this.expiryGraceMs = expiryGraceMs;
  }

  /**
   * Sweeps expired `pending_uploads` (after grace window) and stale `channel_leases` as of `nowUtcMs`.
   * Note: live leases are authoritative in the `ChannelCoordinator` Durable Object's own SQLite, which
   * expires them lazily on access. The D1 `channel_leases` table is a reserved mirror (ADR 0004) that
   * the coordinator does not currently write, so the lease sweep is a cheap no-op until a mirror writer exists.
   */
  async runSweep(nowUtcMs: number): Promise<CleanupSweepResult> {
    if (!Number.isFinite(nowUtcMs)) {
      throw new RangeError("nowUtcMs must be a finite epoch millisecond timestamp");
    }
    const cutoffUtcMs = Math.trunc(nowUtcMs);
    const uploadCutoffUtcMs = cutoffUtcMs - this.expiryGraceMs;
    let uploadFailure: Error | null = null;
    let expiredUploadsSwept = 0;
    try {
      expiredUploadsSwept = await this.sweepExpiredUploads(uploadCutoffUtcMs);
    } catch (err) {
      uploadFailure = err instanceof Error ? err : new Error(String(err));
    }
    // The lease sweep must still run when storage cleanup fails; rethrow afterwards so the failure surfaces.
    const leaseResult = await this.db.execute(
      "DELETE FROM channel_leases WHERE expires_at_utc_ms <= ?",
      [cutoffUtcMs],
    );
    if (uploadFailure !== null) {
      throw uploadFailure;
    }
    return {
      expiredUploadsSwept,
      staleLeasesCleared: leaseResult.rowsWritten,
    };
  }

  private async sweepExpiredUploads(uploadCutoffUtcMs: number): Promise<number> {
    let totalSwept = 0;
    const errors: Error[] = [];
    const failedUploadIds = new Set<string>();
    let cursor: SweepCursor | null = null;

    while (true) {
      const rows = await this.queryExpiredBatch(uploadCutoffUtcMs, cursor);
      const lastRow = rows.at(-1);
      if (lastRow === undefined) {
        break;
      }
      cursor = { expiresAtUtcMs: lastRow.expires_at_utc_ms, id: lastRow.id };

      const deletedIds = await this.deleteOrphanObjects(rows, failedUploadIds, errors);
      totalSwept += await this.deletePendingRowsChunked(deletedIds);

      if (rows.length < this.batchSize) {
        break;
      }
    }

    if (errors.length > 0) {
      throw new AggregateError(errors, "One or more expired upload objects failed storage cleanup");
    }
    return totalSwept;
  }

  private async queryExpiredBatch(
    uploadCutoffUtcMs: number,
    cursor: SweepCursor | null,
  ): Promise<readonly ExpiredUploadRow[]> {
    const baseSelect = `
      SELECT p.id, p.target_id, p.object_key, p.expires_at_utc_ms,
             EXISTS (
               SELECT 1 FROM stored_objects s
               WHERE s.target_id = p.target_id AND s.object_key = p.object_key
             ) AS is_committed
      FROM pending_uploads p
    `;
    if (cursor === null) {
      const result = await this.db.query<ExpiredUploadRow>(
        `${baseSelect}
         WHERE p.expires_at_utc_ms <= ?
         ORDER BY p.expires_at_utc_ms ASC, p.id ASC
         LIMIT ?`,
        [uploadCutoffUtcMs, this.batchSize],
      );
      return result.rows;
    }
    const result = await this.db.query<ExpiredUploadRow>(
      `${baseSelect}
       WHERE p.expires_at_utc_ms <= ?
         AND (p.expires_at_utc_ms > ? OR (p.expires_at_utc_ms = ? AND p.id > ?))
       ORDER BY p.expires_at_utc_ms ASC, p.id ASC
       LIMIT ?`,
      [uploadCutoffUtcMs, cursor.expiresAtUtcMs, cursor.expiresAtUtcMs, cursor.id, this.batchSize],
    );
    return result.rows;
  }

  private async deletePendingRowsChunked(ids: readonly string[]): Promise<number> {
    let deleted = 0;
    for (let offset = 0; offset < ids.length; offset += MAX_SQL_IN_PARAMS) {
      const chunk = ids.slice(offset, offset + MAX_SQL_IN_PARAMS);
      const placeholders = chunk.map(() => "?").join(", ");
      const res = await this.db.execute(
        `DELETE FROM pending_uploads WHERE id IN (${placeholders})`,
        chunk,
      );
      deleted += res.rowsWritten;
    }
    return deleted;
  }

  private async deleteOrphanObjects(
    rows: readonly ExpiredUploadRow[],
    failedUploadIds: Set<string>,
    errors: Error[],
  ): Promise<string[]> {
    const deletableIds: string[] = [];
    for (const row of rows) {
      if (failedUploadIds.has(row.id)) {
        continue;
      }
      if (Number(row.is_committed) === 1) {
        deletableIds.push(row.id);
        continue;
      }
      try {
        await this.storage.delete(row.target_id, row.object_key);
        deletableIds.push(row.id);
      } catch (err) {
        failedUploadIds.add(row.id);
        errors.push(err instanceof Error ? err : new Error(String(err)));
      }
    }
    return deletableIds;
  }
}
