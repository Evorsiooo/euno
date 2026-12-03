import type {
  Coordinator,
  LeaseAcquireResult,
  LeaseRequest,
  RateLimitRequest,
  RateLimitResult,
  UsageIncrement,
  UsageReading,
  UsageStore,
} from "../../contracts";
import { MemoryUsageStore } from "../usage/MemoryUsageStore";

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

/**
 * Deterministic in-memory `Coordinator` and `UsageStore` for local tests
 * and non-Cloudflare single-process development (ADR 0003, ADR 0004).
 */
export class LocalCoordinator implements Coordinator, UsageStore {
  private readonly leases = new Map<string, LocalLeaseRecord>();
  private readonly rateLimits = new Map<string, LocalRateLimitRecord>();
  private readonly usage = new MemoryUsageStore();
  private readonly nowFn: () => number;

  constructor(options: LocalCoordinatorOptions = {}) {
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

  /** Adds usage increments to the in-memory counters. */
  addUsage(increments: readonly UsageIncrement[], nowUtcMs: number): Promise<void> {
    return this.usage.addUsage(increments, nowUtcMs);
  }

  /** Returns every counter in the day and month windows that contain `nowUtcMs`. */
  readCurrentUsage(nowUtcMs: number): Promise<readonly UsageReading[]> {
    return this.usage.readCurrentUsage(nowUtcMs);
  }
}
