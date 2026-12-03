import type {
  UsageCheckRequest,
  UsageDecision,
  UsageEvaluator,
  UsageLimit,
  UsageOverview,
  UsageReading,
  UsageRecorder,
  UsageSettings,
  UsageSettingsStore,
  UsageStore,
} from "../../contracts";
import { evaluateUsage } from "./evaluate";
import type { MetricRegistry } from "./registry";
import { DEFAULT_USAGE_SETTINGS } from "./validate";
import { usageWindowKey } from "./windows";

export const DEFAULT_USAGE_SCOPE = "site";

export interface CachedUsageEvaluatorOptions {
  readonly registry: MetricRegistry;
  readonly store: UsageStore;
  readonly settingsStore: UsageSettingsStore;
  /** Adds this process's not-yet-flushed counts to what the store returns. */
  readonly recorder?: UsageRecorder;
  readonly nowFn?: () => number;
}

interface Snapshot {
  readonly loadedAtMs: number;
  /** The UTC windows the counters were read in; a snapshot from an earlier window is stale. */
  readonly dayKey: string;
  readonly monthKey: string;
  readonly settings: UsageSettings;
  readonly limits: ReadonlyMap<string, UsageLimit>;
  readonly usage: ReadonlyMap<string, number>;
  /** What this process had already flushed when the counters were read; later flushes are not in `usage`. */
  readonly flushedAtLoad: ReadonlyMap<string, number>;
}

function key(scope: string, provider: string, metric: string): string {
  return [scope, provider, metric].join("\u0000");
}

function usageKey(reading: Pick<UsageReading, "provider" | "metric">): string {
  return [reading.provider, reading.metric].join("\u0000");
}

/**
 * Settings and counters are read together and cached for `settings.cacheSeconds`
 * (an admin setting; 0 disables the cache). Concurrent callers share one load.
 * If a load fails, the last good snapshot is kept; with none, the error is thrown.
 */
export class CachedUsageEvaluator implements UsageEvaluator {
  private snapshot: Snapshot | null = null;
  private loading: Promise<Snapshot> | null = null;
  private retryNotBeforeMs = 0;
  private generation = 0;
  private readonly nowFn: () => number;

  constructor(private readonly options: CachedUsageEvaluatorOptions) {
    this.nowFn = options.nowFn ?? Date.now;
  }

  invalidate(): void {
    this.generation += 1;
    this.retryNotBeforeMs = 0;
    this.snapshot = null;
  }

  /** Settings from the last load, or the defaults before any load. Never reads the store. */
  cachedSettings(): UsageSettings {
    return this.snapshot?.settings ?? DEFAULT_USAGE_SETTINGS;
  }

  async check(request: UsageCheckRequest): Promise<UsageDecision> {
    const snap = await this.current();
    this.options.registry.require(request);
    return this.decide(snap, request);
  }

  async overview(): Promise<UsageOverview> {
    const snap = await this.current();
    const rows = this.options.registry.list().map((source) => ({
      source,
      decision: this.decide(snap, { metric: source.metric, provider: source.provider }),
    }));
    return { settings: snap.settings, rows, capturedAtUtcMs: snap.loadedAtMs };
  }

  private decide(snap: Snapshot, request: UsageCheckRequest): UsageDecision {
    const amount = request.amount ?? 0;
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError("Usage amount must be a non-negative finite number");
    }
    const stored = snap.usage.get(usageKey(request)) ?? 0;
    const recorder = this.options.recorder;
    const pending = recorder?.pendingAmount(request.metric, request.provider) ?? 0;
    const flushedSince =
      (recorder?.flushedAmount(request.metric, request.provider) ?? 0) - (snap.flushedAtLoad.get(usageKey(request)) ?? 0);
    return evaluateUsage({
      metric: request.metric,
      provider: request.provider,
      settings: snap.settings,
      limit: snap.limits.get(key(request.scope ?? DEFAULT_USAGE_SCOPE, request.provider, request.metric)),
      used: stored + flushedSince + pending,
      amount,
      optional: request.optional === true,
    });
  }

  private isFresh(snap: Snapshot, now: number): boolean {
    const sameWindows = usageWindowKey("day", now) === snap.dayKey && usageWindowKey("month", now) === snap.monthKey;
    return sameWindows && now - snap.loadedAtMs < snap.settings.cacheSeconds * 1_000;
  }

  private async current(): Promise<Snapshot> {
    const cached = this.snapshot;
    const now = this.nowFn();
    if (cached !== null && this.isFresh(cached, now)) {
      return cached;
    }
    if (cached !== null && now < this.retryNotBeforeMs) {
      return cached;
    }
    const generation = this.generation;
    this.loading ??= this.load(now).finally(() => {
      this.loading = null;
    });
    let loaded: Snapshot;
    try {
      loaded = await this.loading;
    } catch (error) {
      if (cached !== null && generation === this.generation) {
        // Keep serving the last good data and do not hit a failing store on every call.
        this.retryNotBeforeMs = now + Math.max(cached.settings.cacheSeconds, 5) * 1_000;
        return cached;
      }
      throw error;
    }
    if (generation !== this.generation) {
      // invalidate() ran while this load was in flight: its data may predate the change, so load again.
      return this.current();
    }
    this.snapshot = loaded;
    return loaded;
  }

  private async load(now: number): Promise<Snapshot> {
    // Captured before reading, so a flush during the read is counted twice (safe) rather than not at all.
    const flushedAtLoad = new Map<string, number>();
    for (const source of this.options.registry.list()) {
      flushedAtLoad.set(usageKey(source), this.options.recorder?.flushedAmount(source.metric, source.provider) ?? 0);
    }
    const [settings, limits, readings] = await Promise.all([
      this.options.settingsStore.loadSettings(),
      this.options.settingsStore.listLimits(),
      this.options.store.readCurrentUsage(now),
    ]);
    return {
      flushedAtLoad,
      loadedAtMs: now,
      dayKey: usageWindowKey("day", now),
      monthKey: usageWindowKey("month", now),
      settings: settings ?? DEFAULT_USAGE_SETTINGS,
      limits: new Map(limits.map((limit) => [key(limit.scope, limit.provider, limit.metric), limit])),
      usage: new Map(readings.map((reading) => [usageKey(reading), reading.used])),
    };
  }
}
