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
import type { ChannelCoordinator } from "./ChannelCoordinator";

const GLOBAL_COORDINATOR_NAME = "global-rate-limit";

/** Configuration for `CloudflareCoordinator`. */
export interface CloudflareCoordinatorOptions {
  readonly namespace: DurableObjectNamespace<ChannelCoordinator>;
  /** Told about each call to a coordinator object (each is a billed request). */
  readonly onCall?: () => void;
}

/**
 * Strongly consistent Cloudflare Durable Object implementation of `Coordinator`
 * and `UsageStore` (ADR 0003, ADR 0004).
 *
 * Routes channel leases to `channel:<channelId>` and global rate limits plus
 * usage counters to the `global-rate-limit` coordinator instance.
 */
export class CloudflareCoordinator implements Coordinator, UsageStore {
  private readonly namespace: DurableObjectNamespace<ChannelCoordinator>;

  private readonly onCall: () => void;

  constructor(options: CloudflareCoordinatorOptions) {
    if (!options.namespace) {
      throw new Error("CloudflareCoordinator requires a COORDINATOR DurableObjectNamespace");
    }
    this.namespace = options.namespace;
    this.onCall = options.onCall ?? (() => undefined);
  }

  /** Atomically acquires a live-broadcast lease for `request.channelId`. */
  acquireLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    return this.getChannelStub(request.channelId).acquireLease(request);
  }

  /** Extends an active lease held by `request.holderId`. */
  renewLease(request: LeaseRequest): Promise<LeaseAcquireResult> {
    return this.getChannelStub(request.channelId).renewLease(request);
  }

  /** The active lease of `channelId`, or `null`. */
  getLease(channelId: string): Promise<LeaseState | null> {
    return this.getChannelStub(channelId).getLease(channelId);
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

  /** Adds usage increments on the global coordinator Durable Object. */
  addUsage(increments: readonly UsageIncrement[], nowUtcMs: number): Promise<void> {
    return this.getGlobalStub().addUsage(increments, nowUtcMs);
  }

  /** Reads the current UTC day and month counters from the global coordinator. */
  readCurrentUsage(nowUtcMs: number): Promise<readonly UsageReading[]> {
    return this.getGlobalStub().readCurrentUsage(nowUtcMs);
  }

  private getChannelStub(channelId: string): DurableObjectStub<ChannelCoordinator> {
    this.onCall();
    if (channelId.trim().length === 0) {
      throw new Error("channelId must be a non-empty string");
    }
    return this.namespace.getByName(`channel:${channelId}`);
  }

  private getGlobalStub(): DurableObjectStub<ChannelCoordinator> {
    this.onCall();
    return this.namespace.getByName(GLOBAL_COORDINATOR_NAME);
  }
}
