/**
 * Strongly consistent coordination contract (ADR 0003, ADR 0004).
 *
 * Replaces isolate-memory state and eventually-consistent KV for atomic live DJ
 * leases, channel timeline advance locks, and rate-limit counters.
 */

export interface LeaseRequest {
  readonly channelId: string;
  readonly holderId: string;
  readonly ttlSeconds: number;
}

export interface LeaseAcquireResult {
  readonly acquired: boolean;
  readonly currentHolderId: string | null;
  readonly expiresAtUtcMs: number;
  /**
   * The fencing epoch of the lease: it grows on every takeover and stays the same while the same
   * holder keeps or renews the lease. `0` when no lease is held. A write that follows the lease
   * carries it, so a holder that lost the lease cannot write late.
   */
  readonly epoch: number;
}

/** An active lease, as read back by {@link Coordinator.getLease}. */
export interface LeaseState {
  readonly holderId: string;
  readonly epoch: number;
  readonly expiresAtUtcMs: number;
}

export interface RateLimitRequest {
  /** Scoped key (e.g. `route:/api/admin/ping:actor:<id>`), never raw unhashed listener IPs. */
  readonly key: string;
  readonly maxRequests: number;
  readonly windowSeconds: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly resetAtUtcMs: number;
}

/** One live holder per channel, with fencing epochs. */
export interface LeaseCoordinator {
  acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult>;
  renewLease(request: LeaseRequest): Promise<LeaseAcquireResult>;
  releaseLease(channelId: string, holderId: string): Promise<boolean>;
  /** The active (unexpired) lease of `channelId`, or `null`. */
  getLease(channelId: string): Promise<LeaseState | null>;
  /** Releases any active lease for `channelId` regardless of holder (admin override). */
  forceReleaseLease(channelId: string): Promise<boolean>;
}

/** Counts requests per key in a time window. */
export interface RateLimiter {
  checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult>;
}

/** What a host's coordinator offers: both, kept apart so code can ask for only the half it uses. */
export interface Coordinator extends LeaseCoordinator, RateLimiter {}
