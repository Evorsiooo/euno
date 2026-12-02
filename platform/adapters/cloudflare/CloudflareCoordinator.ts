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
import { QuotaCircuitBreaker, type QuotaCircuitThresholds } from "../quota";
import type { ChannelCoordinator } from "./ChannelCoordinator";

const GLOBAL_COORDINATOR_NAME = "global-rate-limit";

/** Configuration for `CloudflareCoordinator`. */
export interface CloudflareCoordinatorOptions {
  readonly namespace: DurableObjectNamespace<ChannelCoordinator>;
  readonly quotaLimits: QuotaLimits;
  readonly quotaThresholds?: Partial<QuotaCircuitThresholds>;
}

/**
 * Strongly consistent Cloudflare Durable Object implementation of `Coordinator`
 * and `QuotaAccountant` (ADR 0003, ADR 0004).
 *
 * Routes channel leases to `channel:<channelId>` and global rate limits plus
 * quota counters to the `global-rate-limit` coordinator instance.
 */
export class CloudflareCoordinator implements Coordinator, QuotaAccountant {
  private readonly namespace: DurableObjectNamespace<ChannelCoordinator>;
  private readonly breaker: QuotaCircuitBreaker;

  constructor(options: CloudflareCoordinatorOptions) {
    if (!options.namespace) {
      throw new Error("CloudflareCoordinator requires a COORDINATOR DurableObjectNamespace");
    }
    this.namespace = options.namespace;
    this.breaker = new QuotaCircuitBreaker(options.quotaLimits, options.quotaThresholds);
  }

  /** Atomically acquires a live-broadcast lease for `request.channelId`. */
  acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    return this.getChannelStub(request.channelId).acquireLease(request);
  }

  /** Extends an active lease held by `request.holderId`. */
  renewLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    return this.getChannelStub(request.channelId).renewLease(request);
  }

  /** Releases an active lease only if currently owned by `holderId`. */
  releaseLease(channelId: string, holderId: string): Promise<boolean> {
    return this.getChannelStub(channelId).releaseLease(channelId, holderId);
  }

  /** Releases any active lease for `channelId` regardless of holder (admin override). */
  forceReleaseLease(channelId: string): Promise<boolean> {
    return this.getChannelStub(channelId).forceReleaseLease(channelId);
  }

  /** Atomically checks and increments a fixed-window rate-limit counter. */
  checkAndIncrementRateLimit(request: RateLimitRequest): Promise<RateLimitResult> {
    return this.getGlobalStub().checkAndIncrementRateLimit(request);
  }

  /** Records non-negative quota usage on the global coordinator Durable Object. */
  recordUsage(metric: QuotaMetricKey, amount: number, nowUtcMs?: number): Promise<void> {
    return this.getGlobalStub().recordQuotaUsage(metric, amount, nowUtcMs);
  }

  /** Reads the active UTC day and month quota counters from the global coordinator. */
  getSnapshot(nowUtcMs?: number): Promise<QuotaUsageSnapshot> {
    return this.getGlobalStub().getQuotaSnapshot(nowUtcMs);
  }

  /** Evaluates current quota usage (plus optional candidate delta) against circuit limits. */
  async checkBudget(request?: QuotaBudgetCheckRequest): Promise<QuotaGateDecision> {
    const snapshot = await this.getSnapshot(request?.nowUtcMs);
    return this.breaker.evaluate(snapshot, request);
  }

  private getChannelStub(channelId: string): DurableObjectStub<ChannelCoordinator> {
    if (channelId.trim().length === 0) {
      throw new Error("channelId must be a non-empty string");
    }
    return this.namespace.getByName(`channel:${channelId}`);
  }

  private getGlobalStub(): DurableObjectStub<ChannelCoordinator> {
    return this.namespace.getByName(GLOBAL_COORDINATOR_NAME);
  }
}
