import type {
  Coordinator,
  Database,
  LeaseAcquireResult,
  LeaseRequest,
  LeaseState,
  RateLimitRequest,
  RateLimitResult,
  UsageIncrement,
  UsageReading,
  UsageStore,
} from "../../contracts";
import { assertValidIncrements } from "../usage/validate";
import { currentWindowKeys, usageWindowKey } from "../usage/windows";
import { assertLeaseIds, validateLeaseRequest, validateRateLimitRequest } from "./validate";

export interface SqlCoordinatorOptions {
  readonly db: Database;
  /** Clock in UTC milliseconds. Defaults to `Date.now`. */
  readonly nowFn?: () => number;
}

interface LeaseRow extends Record<string, unknown> {
  readonly holder_id: string;
  readonly expires_at_utc_ms: number;
  readonly epoch: number;
}

interface RateRow extends Record<string, unknown> {
  readonly count: number;
  readonly reset_at_utc_ms: number;
}

interface UsageRow extends Record<string, unknown> {
  readonly provider: string;
  readonly metric: string;
  readonly window_kind: string;
  readonly used: number;
}

const NOT_HELD: LeaseAcquireResult = { acquired: false, currentHolderId: null, expiresAtUtcMs: 0, epoch: 0 };

/**
 * `Coordinator` and `UsageStore` on top of the app's own `Database` (ADR 0003, decision 4;
 * `docs/architecture/multi-host.md`, section 2). Every operation is one conditional statement, so
 * it is atomic on SQLite, Turso/libSQL and D1 without an interactive transaction. A SQLite file is
 * only correct with one process; several processes need Turso/libSQL.
 *
 * Needs the tables `channel_leases`, `rate_limits` and `usage_counters` (migrations). Expired
 * rate-limit rows are removed by the cleanup sweep, not on each call, to spare the host's write budget.
 */
export class SqlCoordinator implements Coordinator, UsageStore {
  private readonly db: Database;
  private readonly nowFn: () => number;

  constructor(options: SqlCoordinatorOptions) {
    this.db = options.db;
    this.nowFn = options.nowFn ?? Date.now;
  }

  async acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseRequest(request);
    // One retry: the holder we lost to may expire and be swept between our write and our read.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const now = Math.trunc(this.nowFn());
      const expiresAt = now + ttlMs;
      const won = await this.db.query<LeaseRow>(
        // The epoch of a takeover is the larger of "previous + 1" and the time of the takeover, so it
        // still grows when the sweep has deleted the expired row (the time is later than any earlier epoch).
        `INSERT INTO channel_leases (channel_id, holder_id, session_id, acquired_at_utc_ms, expires_at_utc_ms, epoch)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(channel_id) DO UPDATE SET
           acquired_at_utc_ms = CASE WHEN channel_leases.holder_id = excluded.holder_id AND channel_leases.expires_at_utc_ms > ?
             THEN channel_leases.acquired_at_utc_ms ELSE excluded.acquired_at_utc_ms END,
           holder_id = excluded.holder_id,
           session_id = excluded.session_id,
           expires_at_utc_ms = excluded.expires_at_utc_ms,
           epoch = CASE WHEN channel_leases.holder_id = excluded.holder_id AND channel_leases.expires_at_utc_ms > ?
             THEN channel_leases.epoch ELSE max(channel_leases.epoch + 1, ?) END
         WHERE channel_leases.holder_id = excluded.holder_id OR channel_leases.expires_at_utc_ms <= ?
         RETURNING holder_id, expires_at_utc_ms, epoch`,
        [request.channelId, request.holderId, request.holderId, now, expiresAt, now, now, now, now, now],
      );
      const row = won.rows[0];
      if (row !== undefined) {
        return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: expiresAt, epoch: row.epoch };
      }
      const current = await this.readLease(request.channelId);
      if (current !== undefined) {
        return { acquired: false, currentHolderId: current.holder_id, expiresAtUtcMs: current.expires_at_utc_ms, epoch: current.epoch };
      }
    }
    return NOT_HELD;
  }

  async renewLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseRequest(request);
    const now = Math.trunc(this.nowFn());
    const expiresAt = now + ttlMs;
    const renewed = await this.db.query<LeaseRow>(
      `UPDATE channel_leases SET expires_at_utc_ms = ?
       WHERE channel_id = ? AND holder_id = ? AND expires_at_utc_ms > ?
       RETURNING holder_id, expires_at_utc_ms, epoch`,
      [expiresAt, request.channelId, request.holderId, now],
    );
    const renewedRow = renewed.rows[0];
    if (renewedRow !== undefined) {
      return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: expiresAt, epoch: renewedRow.epoch };
    }
    const current = await this.readLease(request.channelId);
    if (current === undefined || current.expires_at_utc_ms <= now) {
      return NOT_HELD;
    }
    return { acquired: false, currentHolderId: current.holder_id, expiresAtUtcMs: current.expires_at_utc_ms, epoch: current.epoch };
  }

  async getLease(channelId: string): Promise<LeaseState | null> {
    assertLeaseIds(channelId);
    const now = Math.trunc(this.nowFn());
    const current = await this.readLease(channelId);
    return current === undefined || current.expires_at_utc_ms <= now
      ? null
      : { holderId: current.holder_id, epoch: current.epoch, expiresAtUtcMs: current.expires_at_utc_ms };
  }

  async releaseLease(channelId: string, holderId: string): Promise<boolean> {
    assertLeaseIds(channelId, holderId);
    const now = Math.trunc(this.nowFn());
    const released = await this.db.query(
      "UPDATE channel_leases SET expires_at_utc_ms = 0 WHERE channel_id = ? AND holder_id = ? AND expires_at_utc_ms > ? RETURNING channel_id",
      [channelId, holderId, now],
    );
    return released.rows.length > 0;
  }

  async forceReleaseLease(channelId: string): Promise<boolean> {
    assertLeaseIds(channelId);
    const now = Math.trunc(this.nowFn());
    // Ended, not deleted: the row keeps the epoch, so the next takeover still gets a larger one.
    const before = await this.readLease(channelId);
    if (before === undefined || before.expires_at_utc_ms <= now) {
      return false;
    }
    const ended = await this.db.query(
      "UPDATE channel_leases SET expires_at_utc_ms = 0 WHERE channel_id = ? AND expires_at_utc_ms > ? RETURNING channel_id",
      [channelId, now],
    );
    return ended.rows.length > 0;
  }

  /**
   * Fixed window. One upsert starts a new window when the old one ended, and otherwise adds 1, but
   * only while the count is below the limit. A refused call therefore writes nothing (it only reads
   * the row back), so a flood does not spend the host's write budget.
   */
  async checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult> {
    const { maxRequests, windowMs } = validateRateLimitRequest(request);
    // One retry: the row of a finished window may be swept between our write and our read.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const now = Math.trunc(this.nowFn());
      const counted = await this.db.query<RateRow>(
        `INSERT INTO rate_limits (bucket_key, count, reset_at_utc_ms) VALUES (?, 1, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET
           count = CASE WHEN rate_limits.reset_at_utc_ms <= ? THEN 1 ELSE rate_limits.count + 1 END,
           reset_at_utc_ms = CASE WHEN rate_limits.reset_at_utc_ms <= ? THEN excluded.reset_at_utc_ms ELSE rate_limits.reset_at_utc_ms END
         WHERE rate_limits.reset_at_utc_ms <= ? OR rate_limits.count < ?
         RETURNING count, reset_at_utc_ms`,
        [request.key, now + windowMs, now, now, now, maxRequests],
      );
      const row = counted.rows[0];
      if (row !== undefined) {
        return { allowed: true, remaining: Math.max(0, maxRequests - row.count), resetAtUtcMs: row.reset_at_utc_ms };
      }
      const current = (
        await this.db.query<RateRow>("SELECT count, reset_at_utc_ms FROM rate_limits WHERE bucket_key = ?", [request.key])
      ).rows[0];
      if (current !== undefined) {
        return { allowed: false, remaining: 0, resetAtUtcMs: current.reset_at_utc_ms };
      }
    }
    throw new Error("Rate limit counter returned no row");
  }

  /** All increments are validated first and written as one atomic batch. */
  async addUsage(increments: readonly UsageIncrement[], nowUtcMs: number): Promise<void> {
    assertValidIncrements(increments);
    if (increments.length === 0) {
      return;
    }
    const timestamp = Math.trunc(nowUtcMs);
    await this.db.batch(
      increments.map((item) => ({
        sql: `INSERT INTO usage_counters (provider, metric, window_kind, window_key, used, updated_at_utc_ms)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(provider, metric, window_kind, window_key) DO UPDATE SET
                used = usage_counters.used + excluded.used,
                updated_at_utc_ms = excluded.updated_at_utc_ms`,
        params: [item.provider, item.metric, item.window, usageWindowKey(item.window, timestamp), item.amount, timestamp],
      })),
    );
  }

  /** Every counter in the day and month windows that contain `nowUtcMs`. */
  async readCurrentUsage(nowUtcMs: number): Promise<readonly UsageReading[]> {
    const keys = currentWindowKeys(Math.trunc(nowUtcMs));
    const rows = await this.db.query<UsageRow>(
      `SELECT provider, metric, window_kind, used FROM usage_counters
       WHERE (window_kind = 'day' AND window_key = ?) OR (window_kind = 'month' AND window_key = ?)`,
      [keys.day, keys.month],
    );
    const readings: UsageReading[] = [];
    for (const row of rows.rows) {
      if (row.window_kind === "day" || row.window_kind === "month") {
        readings.push({ provider: row.provider, metric: row.metric, window: row.window_kind, used: row.used });
      }
    }
    return readings;
  }

  private async readLease(channelId: string): Promise<LeaseRow | undefined> {
    const result = await this.db.query<LeaseRow>(
      "SELECT holder_id, expires_at_utc_ms, epoch FROM channel_leases WHERE channel_id = ?",
      [channelId],
    );
    return result.rows[0];
  }
}
