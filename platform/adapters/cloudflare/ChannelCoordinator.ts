import { DURABLE_OBJECTS_PROVIDER } from "../usage/hostSources";
import { DurableObject } from "cloudflare:workers";
import type { LeaseAcquireResult, LeaseRequest, LeaseState, RateLimitRequest, RateLimitResult, UsageIncrement, UsageReading } from "../../contracts";
import { validateLeaseRequest, validateRateLimitRequest } from "../coordinator/validate";
import { assertValidIncrements } from "../usage/validate";
import { currentWindowKeys, usageWindowKey } from "../usage/windows";

interface LeaseRow extends Record<string, SqlStorageValue> {
  holder_id: string;
  expires_at_utc_ms: number;
  epoch: number;
}

interface RateLimitRow extends Record<string, SqlStorageValue> {
  count: number;
  reset_at_utc_ms: number;
}

interface UsageCounterRow extends Record<string, SqlStorageValue> {
  provider: string;
  metric: string;
  window_kind: string;
  used: number;
}

/**
 * Per-channel SQLite-backed Durable Object coordinator (ADR 0003, ADR 0004).
 *
 * Deployed on Cloudflare's Free plan via `new_sqlite_classes` migration so
 * atomic live-DJ leases, rate-limit counters, and usage counters stay
 * strongly consistent without consuming Workers KV's 1,000 writes/day limit.
 */
export class ChannelCoordinator extends DurableObject<Env> {
  /** Rows this object wrote since they were last added to the counters. Lost if the object is evicted first. */
  private rowsWritten = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Schema initialization runs once inside blockConcurrencyWhile before any RPC method executes.
    void ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS channel_leases (
          channel_id TEXT PRIMARY KEY,
          holder_id TEXT NOT NULL,
          expires_at_utc_ms INTEGER NOT NULL,
          epoch INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS rate_limits (
          bucket_key TEXT PRIMARY KEY,
          count INTEGER NOT NULL,
          reset_at_utc_ms INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits (reset_at_utc_ms);
        CREATE TABLE IF NOT EXISTS usage_counters (
          provider TEXT NOT NULL,
          metric TEXT NOT NULL,
          window_kind TEXT NOT NULL,
          window_key TEXT NOT NULL,
          used INTEGER NOT NULL,
          updated_at_utc_ms INTEGER NOT NULL,
          PRIMARY KEY (provider, metric, window_kind, window_key)
        );
      `);
      // A Durable Object created before the epoch existed has the table without the column.
      const columns = this.ctx.storage.sql.exec<{ name: string }>("PRAGMA table_info(channel_leases)").toArray();
      if (!columns.some((c) => c.name === "epoch")) {
        this.ctx.storage.sql.exec("ALTER TABLE channel_leases ADD COLUMN epoch INTEGER NOT NULL DEFAULT 0");
      }
    });
  }

  /** Nothing to do here: the host that wakes itself replaces this. */
  override async alarm(): Promise<void> {}

  /** Sets this object's alarm; the host's `alarm()` does the work (one alarm per object, the latest time wins). */
  async wakeIn(seconds: number): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now() + seconds * 1_000);
  }

  /** Verifies that the Durable Object SQLite storage engine is responsive. */
  async healthCheck(): Promise<{ readonly ok: true; readonly storageEngine: "sqlite" }> {
    this.ctx.storage.sql.exec("SELECT 1").one();
    return { ok: true, storageEngine: "sqlite" };
  }

  /**
   * Atomically acquires an exclusive TTL lease for `request.channelId`,
   * allowing re-entry by the same `holderId` or takeover after expiry. A takeover
   * gets a larger epoch (the larger of "previous + 1" and now; same rule as `SqlCoordinator`).
   */
  async acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseRequest(request);
    const nowUtcMs = Date.now();
    const nextExpiryUtcMs = nowUtcMs + ttlMs;

    return this.ctx.storage.transactionSync(() => {
      const existing = this.readLeaseRow(request.channelId);
      if (existing !== undefined && existing.expires_at_utc_ms > nowUtcMs) {
        if (existing.holder_id !== request.holderId) {
          return { acquired: false, currentHolderId: existing.holder_id, expiresAtUtcMs: existing.expires_at_utc_ms, epoch: existing.epoch };
        }
        this.write("UPDATE channel_leases SET expires_at_utc_ms = ? WHERE channel_id = ?", nextExpiryUtcMs, request.channelId);
        return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: nextExpiryUtcMs, epoch: existing.epoch };
      }

      const epoch = Math.max((existing?.epoch ?? 0) + 1, nowUtcMs);
      this.write(`INSERT INTO channel_leases (channel_id, holder_id, expires_at_utc_ms, epoch)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(channel_id) DO UPDATE SET holder_id = excluded.holder_id, expires_at_utc_ms = excluded.expires_at_utc_ms, epoch = excluded.epoch`,
        request.channelId,
        request.holderId,
        nextExpiryUtcMs,
        epoch,
      );
      return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: nextExpiryUtcMs, epoch };
    });
  }

  /**
   * Atomically extends an active lease only if it has not expired and is still
   * owned by `request.holderId`.
   */
  async renewLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseRequest(request);
    const nowUtcMs = Date.now();
    const nextExpiryUtcMs = nowUtcMs + ttlMs;

    return this.ctx.storage.transactionSync(() => {
      const existing = this.readLeaseRow(request.channelId);
      if (existing === undefined || existing.expires_at_utc_ms <= nowUtcMs) {
        return { acquired: false, currentHolderId: null, expiresAtUtcMs: 0, epoch: 0 };
      }
      if (existing.holder_id !== request.holderId) {
        return { acquired: false, currentHolderId: existing.holder_id, expiresAtUtcMs: existing.expires_at_utc_ms, epoch: existing.epoch };
      }
      this.write("UPDATE channel_leases SET expires_at_utc_ms = ? WHERE channel_id = ? AND holder_id = ?",
        nextExpiryUtcMs,
        request.channelId,
        request.holderId,
      );
      return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: nextExpiryUtcMs, epoch: existing.epoch };
    });
  }

  /** The active lease of `channelId`, or `null`. */
  async getLease(channelId: string): Promise<LeaseState | null> {
    if (channelId.trim().length === 0) {
      throw new Error("channelId must be a non-empty string");
    }
    const existing = this.readLeaseRow(channelId);
    return existing === undefined || existing.expires_at_utc_ms <= Date.now()
      ? null
      : { holderId: existing.holder_id, epoch: existing.epoch, expiresAtUtcMs: existing.expires_at_utc_ms };
  }

  /** Releases an active lease if and only if it is currently owned by `holderId`. The row stays, ended, to keep the epoch. */
  async releaseLease(channelId: string, holderId: string): Promise<boolean> {
    if (channelId.trim().length === 0 || holderId.trim().length === 0) {
      throw new Error("channelId and holderId must be non-empty strings");
    }
    const nowUtcMs = Date.now();

    return this.ctx.storage.transactionSync(() => {
      const existing = this.readLeaseRow(channelId);
      if (existing === undefined || existing.expires_at_utc_ms <= nowUtcMs || existing.holder_id !== holderId) {
        return false;
      }
      this.write("UPDATE channel_leases SET expires_at_utc_ms = 0 WHERE channel_id = ? AND holder_id = ?", channelId, holderId);
      return true;
    });
  }

  /** Releases any active lease for `channelId` regardless of holder (admin override). */
  async forceReleaseLease(channelId: string): Promise<boolean> {
    if (channelId.trim().length === 0) {
      throw new Error("channelId must be a non-empty string");
    }
    const nowUtcMs = Date.now();

    return this.ctx.storage.transactionSync(() => {
      const existing = this.readLeaseRow(channelId);
      if (existing === undefined) {
        return false;
      }
      this.write("UPDATE channel_leases SET expires_at_utc_ms = 0 WHERE channel_id = ?", channelId);
      return existing.expires_at_utc_ms > nowUtcMs;
    });
  }

  /** Atomically increments and checks a fixed-window rate-limit counter, pruning expired rows. */
  async checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult> {
    const { maxRequests, windowMs } = validateRateLimitRequest(request);
    const nowUtcMs = Date.now();
    const nextResetUtcMs = nowUtcMs + windowMs;

    return this.ctx.storage.transactionSync(() => {
      this.write("DELETE FROM rate_limits WHERE reset_at_utc_ms <= ?", nowUtcMs);
      const existing = this.ctx.storage.sql
        .exec<RateLimitRow>(
          "SELECT count, reset_at_utc_ms FROM rate_limits WHERE bucket_key = ?",
          request.key,
        )
        .toArray()[0];

      if (existing === undefined) {
        this.write("INSERT INTO rate_limits (bucket_key, count, reset_at_utc_ms) VALUES (?, 1, ?)",
          request.key,
          nextResetUtcMs,
        );
        return {
          allowed: true,
          remaining: Math.max(0, maxRequests - 1),
          resetAtUtcMs: nextResetUtcMs,
        };
      }

      if (existing.count >= maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          resetAtUtcMs: existing.reset_at_utc_ms,
        };
      }

      const updatedCount = existing.count + 1;
      this.write("UPDATE rate_limits SET count = ? WHERE bucket_key = ?",
        updatedCount,
        request.key,
      );
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - updatedCount),
        resetAtUtcMs: existing.reset_at_utc_ms,
      };
    });
  }

  /**
   * Adds increments to the counters of the UTC window that contains `nowUtcMs`.
   * All increments are validated first and written in one transaction.
   */
  async addUsage(increments: readonly UsageIncrement[], nowUtcMs: number): Promise<void> {
    assertValidIncrements(increments);
    const timestampUtcMs = Math.trunc(nowUtcMs);
    const own = this.rowsWritten;
    this.rowsWritten = 0;
    const all: readonly UsageIncrement[] = own > 0 ? [...increments, { provider: DURABLE_OBJECTS_PROVIDER, metric: "db.rows_written", window: "day", amount: own }] : increments;
    this.ctx.storage.transactionSync(() => {
      for (const item of all) {
        this.write(`INSERT INTO usage_counters (provider, metric, window_kind, window_key, used, updated_at_utc_ms)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(provider, metric, window_kind, window_key) DO UPDATE SET
             used = used + excluded.used,
             updated_at_utc_ms = excluded.updated_at_utc_ms`,
          item.provider,
          item.metric,
          item.window,
          usageWindowKey(item.window, timestampUtcMs),
          item.amount,
          timestampUtcMs,
        );
      }
    });
  }

  /** Returns every counter in the day and month windows that contain `nowUtcMs`. */
  async readCurrentUsage(nowUtcMs: number): Promise<readonly UsageReading[]> {
    const keys = currentWindowKeys(Math.trunc(nowUtcMs));
    const rows = this.ctx.storage.sql
      .exec<UsageCounterRow>(
        `SELECT provider, metric, window_kind, used FROM usage_counters
         WHERE (window_kind = 'day' AND window_key = ?) OR (window_kind = 'month' AND window_key = ?)`,
        keys.day,
        keys.month,
      )
      .toArray();
    const readings: UsageReading[] = [];
    for (const row of rows) {
      if (row.window_kind === "day" || row.window_kind === "month") {
        readings.push({ provider: row.provider, metric: row.metric, window: row.window_kind, used: row.used });
      }
    }
    return readings;
  }

  private write(query: string, ...bindings: (string | number)[]): void {
    this.rowsWritten += this.ctx.storage.sql.exec(query, ...bindings).rowsWritten;
  }

  private readLeaseRow(channelId: string): LeaseRow | undefined {
    return this.ctx.storage.sql
      .exec<LeaseRow>(
        "SELECT holder_id, expires_at_utc_ms, epoch FROM channel_leases WHERE channel_id = ?",
        channelId,
      )
      .toArray()[0];
  }
}
