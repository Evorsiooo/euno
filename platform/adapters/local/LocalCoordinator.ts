import type {
  Coordinator,
  LeaseAcquireResult,
  LeaseRequest,
  QuotaAccountant,
  QuotaBudgetCheckRequest,
  QuotaGateDecision,
  QuotaLimits,
  QuotaMetricKey,
  QuotaUsageSnapshot,
  RateLimitRequest,
  RateLimitResult,
} from "../../contracts";
import {
  CLOUDFLARE_FREE_TIER_QUOTA_LIMITS,
  QUOTA_METRIC_KEYS,
  QuotaCircuitBreaker,
  getMetricWindowKey,
  getUtcDayWindow,
  getUtcMonthWindow,
  type QuotaCircuitThresholds,
} from "../quota";

interface LocalLeaseRecord {
  holderId: string;
  expiresAtUtcMs: number;
}

interface LocalRateLimitRecord {
  count: number;
  resetAtUtcMs: number;
}

/** Configuration options for `LocalCoordinator`. */
export interface LocalCoordinatorOptions {
  readonly quotaLimits?: QuotaLimits;
  readonly quotaThresholds?: Partial<QuotaCircuitThresholds>;
  /** Optional clock source in UTC milliseconds for deterministic testing. */
  readonly nowFn?: () => number;
}

function validateLeaseInput(request: LeaseRequest): number {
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

function validateRateLimitInput(request: RateLimitRequest): { maxRequests: number; windowMs: number } {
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

function isKnownQuotaMetric(metric: QuotaMetricKey): boolean {
  return (QUOTA_METRIC_KEYS as readonly string[]).includes(metric);
}

/**
 * Deterministic in-memory `Coordinator` and `QuotaAccountant` for local tests
 * and non-Cloudflare single-process development (ADR 0003, ADR 0004).
 */
export class LocalCoordinator implements Coordinator, QuotaAccountant {
  private readonly leases = new Map<string, LocalLeaseRecord>();
  private readonly rateLimits = new Map<string, LocalRateLimitRecord>();
  private readonly quotaCounts = new Map<string, number>();
  private readonly breaker: QuotaCircuitBreaker;
  private readonly nowFn: () => number;

  constructor(options: LocalCoordinatorOptions = {}) {
    this.breaker = new QuotaCircuitBreaker(
      options.quotaLimits ?? CLOUDFLARE_FREE_TIER_QUOTA_LIMITS,
      options.quotaThresholds,
    );
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /** Atomically acquires a TTL lease for `request.channelId`, reporting conflicts. */
  async acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseInput(request);
    const nowUtcMs = Math.trunc(this.nowFn());
    const nextExpiryUtcMs = nowUtcMs + ttlMs;
    const existing = this.leases.get(request.channelId);

    if (existing !== undefined && existing.expiresAtUtcMs > nowUtcMs) {
      if (existing.holderId !== request.holderId) {
        return {
          acquired: false,
          currentHolderId: existing.holderId,
          expiresAtUtcMs: existing.expiresAtUtcMs,
        };
      }
      existing.expiresAtUtcMs = nextExpiryUtcMs;
      return {
        acquired: true,
        currentHolderId: request.holderId,
        expiresAtUtcMs: nextExpiryUtcMs,
      };
    }

    this.leases.set(request.channelId, {
      holderId: request.holderId,
      expiresAtUtcMs: nextExpiryUtcMs,
    });
    return {
      acquired: true,
      currentHolderId: request.holderId,
      expiresAtUtcMs: nextExpiryUtcMs,
    };
  }

  /** Extends an active lease only if unexpired and still owned by `request.holderId`. */
  async renewLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseInput(request);
    const nowUtcMs = Math.trunc(this.nowFn());
    const nextExpiryUtcMs = nowUtcMs + ttlMs;
    const existing = this.leases.get(request.channelId);

    if (existing === undefined) {
      return { acquired: false, currentHolderId: null, expiresAtUtcMs: 0 };
    }
    if (existing.expiresAtUtcMs <= nowUtcMs) {
      this.leases.delete(request.channelId);
      return { acquired: false, currentHolderId: null, expiresAtUtcMs: 0 };
    }
    if (existing.holderId !== request.holderId) {
      return {
        acquired: false,
        currentHolderId: existing.holderId,
        expiresAtUtcMs: existing.expiresAtUtcMs,
      };
    }
    existing.expiresAtUtcMs = nextExpiryUtcMs;
    return {
      acquired: true,
      currentHolderId: request.holderId,
      expiresAtUtcMs: nextExpiryUtcMs,
    };
  }

  /** Releases an active lease if and only if currently held by `holderId`. */
  async releaseLease(channelId: string, holderId: string): Promise<boolean> {
    if (channelId.trim().length === 0 || holderId.trim().length === 0) {
      throw new Error("channelId and holderId must be non-empty strings");
    }
    const nowUtcMs = Math.trunc(this.nowFn());
    const existing = this.leases.get(channelId);
    if (existing === undefined) {
      return false;
    }
    if (existing.expiresAtUtcMs <= nowUtcMs) {
      this.leases.delete(channelId);
      return false;
    }
    if (existing.holderId !== holderId) {
      return false;
    }
    this.leases.delete(channelId);
    return true;
  }

  /** Releases any active lease for `channelId` regardless of holder (admin override). */
  async forceReleaseLease(channelId: string): Promise<boolean> {
    if (channelId.trim().length === 0) {
      throw new Error("channelId must be a non-empty string");
    }
    const nowUtcMs = Math.trunc(this.nowFn());
    const existing = this.leases.get(channelId);
    if (existing === undefined) {
      return false;
    }
    this.leases.delete(channelId);
    return existing.expiresAtUtcMs > nowUtcMs;
  }

  /** Returns the number of currently tracked rate-limit buckets. */
  getRateLimitBucketCount(): number {
    return this.rateLimits.size;
  }

  /** Increments and checks a fixed-window rate-limit counter, pruning expired buckets. */
  async checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult> {
    const { maxRequests, windowMs } = validateRateLimitInput(request);
    const nowUtcMs = Math.trunc(this.nowFn());
    for (const [bucketKey, record] of this.rateLimits.entries()) {
      if (record.resetAtUtcMs <= nowUtcMs) {
        this.rateLimits.delete(bucketKey);
      }
    }
    const existing = this.rateLimits.get(request.key);

    if (existing === undefined) {
      const resetAtUtcMs = nowUtcMs + windowMs;
      this.rateLimits.set(request.key, { count: 1, resetAtUtcMs });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        resetAtUtcMs,
      };
    }

    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        resetAtUtcMs: existing.resetAtUtcMs,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - existing.count),
      resetAtUtcMs: existing.resetAtUtcMs,
    };
  }

  /** Records non-negative integer quota usage for `metric` in the active UTC window. */
  async recordUsage(
    metric: QuotaMetricKey,
    amount: number,
    nowUtcMs?: number,
  ): Promise<void> {
    if (!isKnownQuotaMetric(metric)) {
      throw new Error(`Unsupported quota metric: ${String(metric)}`);
    }
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError("Quota usage amount must be a non-negative finite number");
    }
    const timestampUtcMs = Math.trunc(nowUtcMs ?? this.nowFn());
    const windowKey = getMetricWindowKey(metric, timestampUtcMs);
    const compoundKey = `${metric}:${windowKey}`;
    const current = this.quotaCounts.get(compoundKey) ?? 0;
    this.quotaCounts.set(compoundKey, current + Math.trunc(amount));
  }

  /** Returns active UTC day and month quota counters as a `QuotaUsageSnapshot`. */
  async getSnapshot(nowUtcMs?: number): Promise<QuotaUsageSnapshot> {
    const capturedAtUtcMs = Math.trunc(nowUtcMs ?? this.nowFn());
    const windowDayUtc = getUtcDayWindow(capturedAtUtcMs);
    const windowMonthUtc = getUtcMonthWindow(capturedAtUtcMs);

    const counts: Record<QuotaMetricKey, number> = {
      d1_reads: this.quotaCounts.get(`d1_reads:${windowDayUtc}`) ?? 0,
      d1_writes: this.quotaCounts.get(`d1_writes:${windowDayUtc}`) ?? 0,
      r2_class_a: this.quotaCounts.get(`r2_class_a:${windowMonthUtc}`) ?? 0,
      r2_class_b: this.quotaCounts.get(`r2_class_b:${windowMonthUtc}`) ?? 0,
      sfu_egress_bytes: this.quotaCounts.get(`sfu_egress_bytes:${windowMonthUtc}`) ?? 0,
      do_requests: this.quotaCounts.get(`do_requests:${windowDayUtc}`) ?? 0,
    };

    return {
      windowDayUtc,
      windowMonthUtc,
      capturedAtUtcMs,
      counts,
    };
  }

  /** Evaluates active quota counters (plus optional projected delta) via `QuotaCircuitBreaker`. */
  async checkBudget(request?: QuotaBudgetCheckRequest): Promise<QuotaGateDecision> {
    const snapshot = await this.getSnapshot(request?.nowUtcMs);
    return this.breaker.evaluate(snapshot, request);
  }
}
