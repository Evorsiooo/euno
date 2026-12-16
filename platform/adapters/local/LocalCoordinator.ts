import type {
  Coordinator,
  LeaseAcquireResult,
  LeaseRequest,
  LeaseState,
  RateLimitRequest,
  RateLimitResult,
  UsageIncrement,
  UsageReading,
  UsageStore,
} from "../../contracts";
import { validateLeaseRequest, validateRateLimitRequest } from "../coordinator/validate";
import { MemoryUsageStore } from "../usage/MemoryUsageStore";

interface LocalLeaseRecord {
  holderId: string;
  expiresAtUtcMs: number;
  epoch: number;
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
    const ttlMs = validateLeaseRequest(request);
    const nowUtcMs = Math.trunc(this.nowFn());
    const nextExpiryUtcMs = nowUtcMs + ttlMs;
    const existing = this.leases.get(request.channelId);

    if (existing !== undefined && existing.expiresAtUtcMs > nowUtcMs) {
      if (existing.holderId !== request.holderId) {
        return {
          acquired: false,
          currentHolderId: existing.holderId,
          expiresAtUtcMs: existing.expiresAtUtcMs,
          epoch: existing.epoch,
        };
      }
      existing.expiresAtUtcMs = nextExpiryUtcMs;
      return {
        acquired: true,
        currentHolderId: request.holderId,
        expiresAtUtcMs: nextExpiryUtcMs,
        epoch: existing.epoch,
      };
    }

    // A takeover: the epoch is the larger of "previous + 1" and now (same rule as `SqlCoordinator`).
    const epoch = Math.max((existing?.epoch ?? 0) + 1, nowUtcMs);
    this.leases.set(request.channelId, {
      holderId: request.holderId,
      expiresAtUtcMs: nextExpiryUtcMs,
      epoch,
    });
    return {
      acquired: true,
      currentHolderId: request.holderId,
      expiresAtUtcMs: nextExpiryUtcMs,
      epoch,
    };
  }

  /** Extends an active lease only if unexpired and still owned by `request.holderId`. */
  async renewLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    const ttlMs = validateLeaseRequest(request);
    const nowUtcMs = Math.trunc(this.nowFn());
    const nextExpiryUtcMs = nowUtcMs + ttlMs;
    const existing = this.leases.get(request.channelId);

    if (existing === undefined) {
      return { acquired: false, currentHolderId: null, expiresAtUtcMs: 0, epoch: 0 };
    }
    if (existing.expiresAtUtcMs <= nowUtcMs) {
      this.leases.delete(request.channelId);
      return { acquired: false, currentHolderId: null, expiresAtUtcMs: 0, epoch: 0 };
    }
    if (existing.holderId !== request.holderId) {
      return {
        acquired: false,
        currentHolderId: existing.holderId,
        expiresAtUtcMs: existing.expiresAtUtcMs,
        epoch: existing.epoch,
      };
    }
    existing.expiresAtUtcMs = nextExpiryUtcMs;
    return {
      acquired: true,
      currentHolderId: request.holderId,
      expiresAtUtcMs: nextExpiryUtcMs,
      epoch: existing.epoch,
    };
  }

  /** The active lease of `channelId`, or `null`. */
  async getLease(channelId: string): Promise<LeaseState | null> {
    if (channelId.trim().length === 0) {
      throw new Error("channelId must be a non-empty string");
    }
    const existing = this.leases.get(channelId);
    if (existing === undefined || existing.expiresAtUtcMs <= Math.trunc(this.nowFn())) {
      return null;
    }
    return { holderId: existing.holderId, epoch: existing.epoch, expiresAtUtcMs: existing.expiresAtUtcMs };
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
    // Kept as an expired record, so the next takeover still gets a larger epoch.
    existing.expiresAtUtcMs = 0;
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
    const wasActive = existing.expiresAtUtcMs > nowUtcMs;
    existing.expiresAtUtcMs = 0;
    return wasActive;
  }

  /** Returns the number of currently tracked rate-limit buckets. */
  getRateLimitBucketCount(): number {
    return this.rateLimits.size;
  }

  /** Increments and checks a fixed-window rate-limit counter, pruning expired buckets. */
  async checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult> {
    const { maxRequests, windowMs } = validateRateLimitRequest(request);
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
