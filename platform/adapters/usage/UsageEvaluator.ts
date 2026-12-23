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
import { SERVER_GROUP } from "../../settings";
import { DEFAULT_USAGE_SETTINGS } from "./validate";

const DEFAULT_RETRY_BOUNDS_SECONDS = {
  min: SERVER_GROUP.defaults.usageRetryMinSeconds,
  max: SERVER_GROUP.defaults.usageRetryMaxSeconds,
};
import type { UsageTotals } from "./totals";
import { usageWindowKey } from "./windows";

export const DEFAULT_USAGE_SCOPE = "site";

export interface CachedUsageEvaluatorOptions {
  readonly registry: MetricRegistry;
  readonly store: UsageStore;
  readonly settingsStore: UsageSettingsStore;
  /** Adds this process's not-yet-flushed counts to what the store returns. */
  readonly recorder?: UsageRecorder;
  /** Retry wait bounds in seconds after a failed read (`server.usageRetryMinSeconds` and `usageRetryMaxSeconds`). */
  readonly retryBoundsSeconds?: () => Promise<{ readonly min: number; readonly max: number }>;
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
  private loading: { readonly generation: number; readonly promise: Promise<Snapshot> } | null = null;
  private lastError: unknown = null;
  private retryNotBeforeMs = 0;
  private generation = 0;
  private lastSettings: UsageSettings = DEFAULT_USAGE_SETTINGS;
  private readonly nowFn: () => number;
  private totals: UsageTotals | null = null;

  constructor(private readonly options: CachedUsageEvaluatorOptions) {
    this.nowFn = options.nowFn ?? Date.now;
  }

  /** Wait after a failed read: the cache time, kept between the admin's retry bounds. */
  private async retryWaitMs(cacheSeconds: number | undefined): Promise<number> {
    const bounds = (await this.options.retryBoundsSeconds?.().catch(() => null)) ?? DEFAULT_RETRY_BOUNDS_SECONDS;
    return Math.min(Math.max(cacheSeconds ?? DEFAULT_USAGE_SETTINGS.cacheSeconds, bounds.min), bounds.max) * 1_000;
  }

  invalidate(): void {
    this.generation += 1;
    this.retryNotBeforeMs = 0;
    this.snapshot = null;
  }

  /** Settings from the last successful load (kept across invalidate()), or the defaults before any load. Never reads the store. */
  cachedSettings(): UsageSettings {
    return this.lastSettings;
  }

  /** Adds sources whose amount is read when asked. A host wires them once its storage exists. */
  addTotals(totals: UsageTotals): void {
    this.totals = totals;
  }

  async check(request: UsageCheckRequest): Promise<UsageDecision> {
    const snap = await this.current();
    if (this.options.registry.get(request) !== undefined) return this.decide(snap, request);
    const total = await this.totals?.read(request);
    if (total === null || total === undefined) this.options.registry.require(request);
    return this.decide(snap, request, total ?? 0);
  }

  async overview(): Promise<UsageOverview> {
    const snap = await this.current();
    const rows = this.options.registry.list().map((source) => ({
      source,
      decision: this.decide(snap, { metric: source.metric, provider: source.provider }),
    }));
    for (const { source, used } of (await this.totals?.list()) ?? []) {
      rows.push({ source, decision: this.decide(snap, { metric: source.metric, provider: source.provider }, used) });
    }
    return { settings: snap.settings, rows, capturedAtUtcMs: snap.loadedAtMs };
  }

  /** `total` is the amount of a current total; without it the counters are used. */
  private decide(snap: Snapshot, request: UsageCheckRequest, total?: number): UsageDecision {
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
      used: total ?? stored + flushedSince + pending,
      amount,
      optional: request.optional === true,
    });
  }

  private sameWindows(snap: Snapshot, now: number): boolean {
    return usageWindowKey("day", now) === snap.dayKey && usageWindowKey("month", now) === snap.monthKey;
  }

  private isFresh(snap: Snapshot, now: number): boolean {
    return this.sameWindows(snap, now) && now - snap.loadedAtMs < snap.settings.cacheSeconds * 1_000;
  }

  private async current(): Promise<Snapshot> {
    const cached = this.snapshot;
    const now = this.nowFn();
    if (cached !== null && this.isFresh(cached, now)) {
      return cached;
    }
    if (now < this.retryNotBeforeMs) {
      return this.fallback(cached, now, this.lastError);
    }
    const generation = this.generation;
    // Never join a load that started before the last invalidate(): its data may predate the change.
    if (this.loading === null || this.loading.generation !== generation) {
      const promise = this.load(now).finally(() => {
        if (this.loading?.promise === promise) {
          this.loading = null;
        }
      });
      this.loading = { generation, promise };
    }
    let loaded: Snapshot;
    try {
      loaded = await this.loading.promise;
    } catch (error) {
      if (generation !== this.generation) {
        return this.current();
      }
      this.lastError = error;
      this.retryNotBeforeMs = now + (await this.retryWaitMs(cached?.settings.cacheSeconds));
      return this.fallback(cached, now, error);
    }
    if (generation !== this.generation) {
      return this.current();
    }
    this.snapshot = loaded;
    this.lastSettings = loaded.settings;
    return loaded;
  }

  /** On a failing store: serve the last good data only if it is from the current UTC windows, else surface the error. */
  private fallback(cached: Snapshot | null, now: number, error: unknown): Snapshot {
    if (cached !== null && this.sameWindows(cached, now)) {
      return cached;
    }
    throw error;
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
