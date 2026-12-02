import { DurableObject } from "cloudflare:workers";
import type { LeaseAcquireResult, LeaseRequest, QuotaMetricKey, QuotaUsageSnapshot, RateLimitRequest, RateLimitResult } from "../../contracts";
import { QUOTA_METRIC_KEYS, getMetricWindowKey, getUtcDayWindow, getUtcMonthWindow, isDailyQuotaMetric } from "../quota";

interface LeaseRow extends Record<string, SqlStorageValue> {
  holder_id: string;
  expires_at_utc_ms: number;
}

interface RateLimitRow extends Record<string, SqlStorageValue> {
  count: number;
  reset_at_utc_ms: number;
}

interface QuotaCounterRow extends Record<string, SqlStorageValue> {
  metric_key: string;
  window_key: string;
  count: number;
}

function validateLeaseRequest(request: LeaseRequest): number {
  if (request.channelId.trim().length === 0) {
    throw new Error("LeaseRequest.channelId must be a non-empty string");
  }
  if (request.holderId.trim().length === 0) {
    throw new Error("LeaseRequest.holderId must be a non-empty string");
  }
  if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0) {
    throw new RangeError("LeaseRequest.ttlSeconds must be a positive finite number");
  }
  return Math.max(1, Math.trunc(request.ttlSeconds * 1_000));
}

function validateRateLimitRequest(request: RateLimitRequest): { maxRequests: number; windowMs: number } {
  if (request.key.trim().length === 0) {
    throw new RangeError("RateLimitRequest.key must be a non-empty string");
  }
  if (!Number.isInteger(request.maxRequests) || request.maxRequests < 1) {
    throw new RangeError("RateLimitRequest.maxRequests must be a positive finite integer");
  }
  if (!Number.isInteger(request.windowSeconds) || request.windowSeconds < 1) {
    throw new RangeError("RateLimitRequest.windowSeconds must be a positive finite integer");
  }
  return {
    maxRequests: request.maxRequests,
    windowMs: request.windowSeconds * 1_000,
  };
}

function isQuotaMetricKey(value: string): value is QuotaMetricKey {
  return (QUOTA_METRIC_KEYS as readonly string[]).includes(value);
}

/**
 * Per-channel SQLite-backed Durable Object coordinator (ADR 0003, ADR 0004).
 *
 * Deployed on Cloudflare's Free plan via `new_sqlite_classes` migration so
 * atomic live-DJ leases, rate-limit counters, and quota usage counters stay
 * strongly consistent without consuming Workers KV's 1,000 writes/day limit.
 */
export class ChannelCoordinator extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Schema initialization runs once inside blockConcurrencyWhile before any RPC method executes.
    void ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS channel_leases (
          channel_id TEXT PRIMARY KEY,
          holder_id TEXT NOT NULL,
          expires_at_utc_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS rate_limits (
          bucket_key TEXT PRIMARY KEY,
          count INTEGER NOT NULL,
          reset_at_utc_ms INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits (reset_at_utc_ms);
        CREATE TABLE IF NOT EXISTS quota_counters (
          metric_key TEXT NOT NULL,
          window_key TEXT NOT NULL,
          count INTEGER NOT NULL,
          updated_at_utc_ms INTEGER NOT NULL,
          PRIMARY KEY (metric_key, window_key)
        );
      `);
    });
  }

  /** Verifies that the Durable Object SQLite storage engine is responsive. */
  async healthCheck(): Promise<{ readonly ok: true; readonly storageEngine: "sqlite" }> {
    this.ctx.storage.sql.exec("SELECT 1").one();
    return { ok: true, storageEngine: "sqlite" };
  }

  /**
   * Atomically acquires an exclusive TTL lease for `request.channelId`,
   * allowing re-entry by the same `holderId` or takeover after expiry.
   */
  async acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseRequest(request);
    const nowUtcMs = Date.now();
    const nextExpiryUtcMs = nowUtcMs + ttlMs;

    return this.ctx.storage.transactionSync(() => {
      const existing = this.readLeaseRow(request.channelId);
      if (existing !== undefined && existing.expires_at_utc_ms > nowUtcMs) {
        if (existing.holder_id !== request.holderId) {
          return { acquired: false, currentHolderId: existing.holder_id, expiresAtUtcMs: existing.expires_at_utc_ms };
        }
        this.ctx.storage.sql.exec("UPDATE channel_leases SET expires_at_utc_ms = ? WHERE channel_id = ?", nextExpiryUtcMs, request.channelId);
        return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: nextExpiryUtcMs };
      }

      this.ctx.storage.sql.exec(
        `INSERT INTO channel_leases (channel_id, holder_id, expires_at_utc_ms)
         VALUES (?, ?, ?)
         ON CONFLICT(channel_id) DO UPDATE SET holder_id = excluded.holder_id, expires_at_utc_ms = excluded.expires_at_utc_ms`,
        request.channelId,
        request.holderId,
        nextExpiryUtcMs,
      );
      return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: nextExpiryUtcMs };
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
      if (existing === undefined) {
        return { acquired: false, currentHolderId: null, expiresAtUtcMs: 0 };
      }
      if (existing.expires_at_utc_ms <= nowUtcMs) {
        this.ctx.storage.sql.exec("DELETE FROM channel_leases WHERE channel_id = ?", request.channelId);
        return { acquired: false, currentHolderId: null, expiresAtUtcMs: 0 };
      }
      if (existing.holder_id !== request.holderId) {
        return { acquired: false, currentHolderId: existing.holder_id, expiresAtUtcMs: existing.expires_at_utc_ms };
      }
      this.ctx.storage.sql.exec(
        "UPDATE channel_leases SET expires_at_utc_ms = ? WHERE channel_id = ? AND holder_id = ?",
        nextExpiryUtcMs,
        request.channelId,
        request.holderId,
      );
      return { acquired: true, currentHolderId: request.holderId, expiresAtUtcMs: nextExpiryUtcMs };
    });
  }

  /** Releases an active lease if and only if it is currently owned by `holderId`. */
  async releaseLease(channelId: string, holderId: string): Promise<boolean> {
    if (channelId.trim().length === 0 || holderId.trim().length === 0) {
      throw new Error("channelId and holderId must be non-empty strings");
    }
    const nowUtcMs = Date.now();

    return this.ctx.storage.transactionSync(() => {
      const existing = this.readLeaseRow(channelId);
      if (existing === undefined) {
        return false;
      }
      if (existing.expires_at_utc_ms <= nowUtcMs) {
        this.ctx.storage.sql.exec("DELETE FROM channel_leases WHERE channel_id = ?", channelId);
        return false;
      }
      if (existing.holder_id !== holderId) {
        return false;
      }
      this.ctx.storage.sql.exec(
        "DELETE FROM channel_leases WHERE channel_id = ? AND holder_id = ?",
        channelId,
        holderId,
      );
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
      this.ctx.storage.sql.exec("DELETE FROM channel_leases WHERE channel_id = ?", channelId);
      return existing.expires_at_utc_ms > nowUtcMs;
    });
  }

  /** Atomically increments and checks a fixed-window rate-limit counter, pruning expired rows. */
  async checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult> {
    const { maxRequests, windowMs } = validateRateLimitRequest(request);
    const nowUtcMs = Date.now();
    const nextResetUtcMs = nowUtcMs + windowMs;

    return this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("DELETE FROM rate_limits WHERE reset_at_utc_ms <= ?", nowUtcMs);
      const existing = this.ctx.storage.sql
        .exec<RateLimitRow>(
          "SELECT count, reset_at_utc_ms FROM rate_limits WHERE bucket_key = ?",
          request.key,
        )
        .toArray()[0];

      if (existing === undefined) {
        this.ctx.storage.sql.exec(
          "INSERT INTO rate_limits (bucket_key, count, reset_at_utc_ms) VALUES (?, 1, ?)",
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
      this.ctx.storage.sql.exec(
        "UPDATE rate_limits SET count = ? WHERE bucket_key = ?",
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
   * Records non-negative integer quota usage for `metric` in the active UTC
   * day or month window. Rejects negative or non-finite increments.
   */
  async recordQuotaUsage(
    metric: QuotaMetricKey,
    amount: number,
    nowUtcMs?: number,
  ): Promise<void> {
    if (!isQuotaMetricKey(metric)) {
      throw new Error(`Unsupported quota metric: ${String(metric)}`);
    }
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError("Quota usage amount must be a non-negative finite number");
    }
    const timestampUtcMs = Math.trunc(nowUtcMs ?? Date.now());
    const windowKey = getMetricWindowKey(metric, timestampUtcMs);
    const delta = Math.trunc(amount);

    this.ctx.storage.sql.exec(
      `INSERT INTO quota_counters (metric_key, window_key, count, updated_at_utc_ms)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(metric_key, window_key) DO UPDATE SET
         count = count + excluded.count,
         updated_at_utc_ms = excluded.updated_at_utc_ms`,
      metric,
      windowKey,
      delta,
      timestampUtcMs,
    );
  }

  /** Returns active UTC day and month quota counters as a `QuotaUsageSnapshot`. */
  async getQuotaSnapshot(nowUtcMs?: number): Promise<QuotaUsageSnapshot> {
    const capturedAtUtcMs = Math.trunc(nowUtcMs ?? Date.now());
    const windowDayUtc = getUtcDayWindow(capturedAtUtcMs);
    const windowMonthUtc = getUtcMonthWindow(capturedAtUtcMs);

    const rows = this.ctx.storage.sql
      .exec<QuotaCounterRow>(
        "SELECT metric_key, window_key, count FROM quota_counters WHERE window_key IN (?, ?)",
        windowDayUtc,
        windowMonthUtc,
      )
      .toArray();

    const counts: Record<QuotaMetricKey, number> = {
      d1_reads: 0,
      d1_writes: 0,
      r2_class_a: 0,
      r2_class_b: 0,
      sfu_egress_bytes: 0,
      do_requests: 0,
    };

    for (const row of rows) {
      if (!isQuotaMetricKey(row.metric_key)) {
        continue;
      }
      const expectedWindow = isDailyQuotaMetric(row.metric_key)
        ? windowDayUtc
        : windowMonthUtc;
      if (row.window_key === expectedWindow) {
        counts[row.metric_key] = row.count;
      }
    }

    return {
      windowDayUtc,
      windowMonthUtc,
      capturedAtUtcMs,
      counts,
    };
  }

  private readLeaseRow(channelId: string): LeaseRow | undefined {
    return this.ctx.storage.sql
      .exec<LeaseRow>(
        "SELECT holder_id, expires_at_utc_ms FROM channel_leases WHERE channel_id = ?",
        channelId,
      )
      .toArray()[0];
  }
}
