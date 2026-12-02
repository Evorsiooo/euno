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

export interface Coordinator {
  acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult>;
  renewLease(request: LeaseRequest): Promise<LeaseAcquireResult>;
  releaseLease(channelId: string, holderId: string): Promise<boolean>;
  /** Releases any active lease for `channelId` regardless of holder (admin override). */
  forceReleaseLease(channelId: string): Promise<boolean>;
  checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult>;
}
