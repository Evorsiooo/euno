import type { Database, ObjectStorage } from "../../contracts";
import { DEFAULT_CLEANUP_SETTINGS, type CleanupSettings } from "./settings";

/** What one sweep removed. */
export interface CleanupSweepResult {
  readonly expiredUploadsSwept: number;
  readonly staleLeasesCleared: number;
  readonly expiredRateLimitsCleared: number;
}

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

function integerAtLeast(value: number | undefined, fallback: number, min: number, name: string): number {
  const chosen = value ?? fallback;
  if (!Number.isInteger(chosen) || chosen < min) {
    throw new RangeError(`ExpiredDataSweeper ${name} must be an integer >= ${min}`);
  }
  return chosen;
}

/** Configuration options for `ExpiredDataSweeper`. */
export interface ExpiredDataSweeperOptions {
  readonly db: Database;
  readonly storage: ObjectStorage;
  /** Maximum expired `pending_uploads` rows processed per chunk (defaults to `100`). */
  readonly batchSize?: number;
  /** Grace period (ms) subtracted from `nowUtcMs` before sweeping `pending_uploads` (defaults to `5_000`). */
  readonly expiryGraceMs?: number;
  /** Most chunks one sweep processes (defaults to no cap). Leftovers wait for the next sweep. */
  readonly maxBatches?: number;
  /**
   * When an object cannot be deleted, its reservation is moved this far into the future so
   * one stubborn row cannot keep blocking the rows behind it (defaults to `0`: leave it).
   */
  readonly retryDelayMs?: number;
}

/**
 * Orphan and stale-lease sweeper (ADR 0002, ADR 0003). Works on any host: it only uses
 * the `Database` and `ObjectStorage` contracts. `CleanupTrigger` decides when it runs.
 *
 * Deletes orphaned objects from `ObjectStorage` before removing their `pending_uploads`
 * reservations (skipping storage deletion if a `stored_objects` record already references
 * `(target_id, object_key)`), and purges expired `channel_leases` and `rate_limits` rows.
 */
export class ExpiredDataSweeper {
  private readonly db: Database;
  private readonly storage: ObjectStorage;
  private readonly batchSize: number;
  private readonly expiryGraceMs: number;
  private readonly maxBatches: number;
  private readonly retryDelayMs: number;

  constructor(options: ExpiredDataSweeperOptions) {
    if (!options.db || !options.storage) {
      throw new Error("ExpiredDataSweeper requires db and storage dependencies");
    }
    this.retryDelayMs = integerAtLeast(options.retryDelayMs, 0, 0, "retryDelayMs");
    this.maxBatches = integerAtLeast(options.maxBatches, Number.MAX_SAFE_INTEGER, 1, "maxBatches");
    this.batchSize = integerAtLeast(options.batchSize, DEFAULT_CLEANUP_SETTINGS.batchSize, 1, "batchSize");
    this.expiryGraceMs = integerAtLeast(options.expiryGraceMs, DEFAULT_CLEANUP_SETTINGS.expiryGraceSeconds * 1_000, 0, "expiryGraceMs");
    this.db = options.db;
    this.storage = options.storage;
  }

  /**
   * Sweeps expired `pending_uploads` (after grace window) and stale `channel_leases` as of `nowUtcMs`.
   * Note: on Cloudflare the live leases and rate limits are in the `ChannelCoordinator` Durable Object's
   * own SQLite, so these two sweeps find nothing there. On hosts that use `SqlCoordinator` they are its tables.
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
      expiredUploadsSwept = await this.sweepExpiredUploads(uploadCutoffUtcMs, cutoffUtcMs);
    } catch (err) {
      uploadFailure = err instanceof Error ? err : new Error(String(err));
    }
    // The lease sweep must still run when storage cleanup fails; rethrow afterwards so the failure surfaces.
    const leaseResult = await this.db.execute(
      "DELETE FROM channel_leases WHERE expires_at_utc_ms <= ?",
      [cutoffUtcMs],
    );
    // `SqlCoordinator` leaves finished rate-limit windows behind instead of deleting them on every call.
    const rateLimitResult = await this.db.execute(
      "DELETE FROM rate_limits WHERE reset_at_utc_ms <= ?",
      [cutoffUtcMs],
    );
    if (uploadFailure !== null) {
      throw uploadFailure;
    }
    return {
      expiredUploadsSwept,
      staleLeasesCleared: leaseResult.rowsWritten,
      expiredRateLimitsCleared: rateLimitResult.rowsWritten,
    };
  }

  private async sweepExpiredUploads(uploadCutoffUtcMs: number, nowUtcMs: number): Promise<number> {
    let totalSwept = 0;
    const errors: Error[] = [];
    const failedUploadIds = new Set<string>();
    let cursor: SweepCursor | null = null;
    let batches = 0;

    while (batches < this.maxBatches) {
      batches += 1;
      const rows = await this.queryExpiredBatch(uploadCutoffUtcMs, cursor);
      const lastRow = rows.at(-1);
      if (lastRow === undefined) {
        break;
      }
      cursor = { expiresAtUtcMs: lastRow.expires_at_utc_ms, id: lastRow.id };

      const deletedIds = await this.deleteOrphanObjects(rows, failedUploadIds, errors);
      await this.postponeFailed(rows.filter((r) => failedUploadIds.has(r.id)).map((r) => r.id), nowUtcMs);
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

  private async postponeFailed(ids: readonly string[], nowUtcMs: number): Promise<void> {
    if (this.retryDelayMs === 0) {
      return;
    }
    for (let offset = 0; offset < ids.length; offset += MAX_SQL_IN_PARAMS) {
      const chunk = ids.slice(offset, offset + MAX_SQL_IN_PARAMS);
      await this.db.execute(
        `UPDATE pending_uploads SET expires_at_utc_ms = ? WHERE id IN (${chunk.map(() => "?").join(", ")})`,
        [nowUtcMs + this.retryDelayMs, ...chunk],
      );
    }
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

/** Builds the sweep function `CleanupTrigger` calls, applying the admin settings to each run. */
export function createSweepRunner(
  db: Database,
  storage: ObjectStorage,
): (nowUtcMs: number, settings: CleanupSettings) => Promise<CleanupSweepResult> {
  return (nowUtcMs, settings) =>
    new ExpiredDataSweeper({
      db,
      storage,
      batchSize: settings.batchSize,
      maxBatches: settings.maxBatchesPerRun,
      expiryGraceMs: settings.expiryGraceSeconds * 1_000,
      // A row whose object cannot be deleted waits one interval, so it cannot block the rows behind it.
      retryDelayMs: settings.intervalSeconds * 1_000,
    }).runSweep(nowUtcMs);
}
