import { DurableObject } from "cloudflare:workers";
import type { RateLimitRequest, RateLimitResult } from "../../contracts";

/**
 * Per-channel SQLite-backed Durable Object coordinator (ADR 0003, ADR 0004).
 *
 * Deployed on Cloudflare's Free plan via `new_sqlite_classes` migration so
 * atomic live-DJ leases and rate-limit counters stay strongly consistent
 * without consuming Workers KV's 1,000 writes/day limit.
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
      `);
    });
  }

  async healthCheck(): Promise<{ readonly ok: true; readonly storageEngine: "sqlite" }> {
    this.ctx.storage.sql.exec("SELECT 1").one();
    return { ok: true, storageEngine: "sqlite" };
  }

  async checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult> {
    const nowUtcMs = Date.now();
    const windowMs = Math.max(1, Math.trunc(request.windowSeconds)) * 1_000;
    const maxRequests = Math.max(1, Math.trunc(request.maxRequests));
    const nextResetUtcMs = nowUtcMs + windowMs;

    const existing = this.ctx.storage.sql
      .exec<{ count: number; reset_at_utc_ms: number }>(
        "SELECT count, reset_at_utc_ms FROM rate_limits WHERE bucket_key = ?",
        request.key,
      )
      .toArray()[0];

    if (existing === undefined || existing.reset_at_utc_ms <= nowUtcMs) {
      this.ctx.storage.sql.exec(
        `INSERT INTO rate_limits (bucket_key, count, reset_at_utc_ms)
         VALUES (?, 1, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at_utc_ms = excluded.reset_at_utc_ms`,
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
  }
}
