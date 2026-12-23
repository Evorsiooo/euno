import type { UsageIncrement, UsageRecorder, UsageStore } from "../../contracts";
import type { MetricRegistry } from "./registry";

export interface BatchedUsageRecorderOptions {
  readonly registry: MetricRegistry;
  readonly store: UsageStore;
  /** Minimum time between flushes, read on every `flushIfDue` so an admin change applies at once. */
  readonly flushIntervalMs: () => number;
  readonly nowFn?: () => number;
}

/**
 * Counts in memory and writes to the store at most once per flush interval, so
 * counting does not spend the write budget it protects. There are no timers
 * (serverless): the host calls `flushIfDue` after a response, for example
 * inside `waitUntil`. A failed flush keeps its counts for the next try.
 */
export class BatchedUsageRecorder implements UsageRecorder {
  private pending = new Map<string, UsageIncrement>();
  /** The batch being written. Still counted as pending until the write ends, so a check never misses it. */
  private inFlight = new Map<string, UsageIncrement>();
  private lastFlushAtMs = Number.NEGATIVE_INFINITY;
  private flushedTotals = new Map<string, number>();
  private flushing: Promise<boolean> | null = null;
  private readonly nowFn: () => number;

  constructor(private readonly options: BatchedUsageRecorderOptions) {
    this.nowFn = options.nowFn ?? Date.now;
  }

  recordUsage(metric: string, provider: string, amount: number): void {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError("Usage amount must be a non-negative finite number");
    }
    const source = this.options.registry.require({ metric, provider });
    const { window } = source;
    if (window === "current") throw new RangeError("A current total is read, never counted");
    const whole = Math.trunc(amount);
    if (whole === 0) {
      return;
    }
    // Counts flushed after a window boundary land in the new window; the error is at most one flush interval.
    const key = `${window}\u0000${provider}\u0000${metric}`;
    const existing = this.pending.get(key);
    this.pending.set(key, {
      metric,
      provider,
      window,
      amount: (existing?.amount ?? 0) + whole,
    });
  }

  pendingAmount(metric: string, provider: string): number {
    let total = 0;
    for (const item of [...this.pending.values(), ...this.inFlight.values()]) {
      if (item.metric === metric && item.provider === provider) {
        total += item.amount;
      }
    }
    return total;
  }

  flushedAmount(metric: string, provider: string): number {
    return this.flushedTotals.get(`${provider}\u0000${metric}`) ?? 0;
  }

  /** Flushes when the interval has passed since the last attempt. Resolves `true` if nothing is left pending. */
  flushIfDue(): Promise<boolean> {
    if (this.nowFn() - this.lastFlushAtMs < this.options.flushIntervalMs()) {
      return Promise.resolve(this.pending.size === 0);
    }
    return this.flush();
  }

  flush(): Promise<boolean> {
    if (this.flushing !== null) {
      return this.flushing;
    }
    this.flushing = this.runFlush().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async runFlush(): Promise<boolean> {
    this.lastFlushAtMs = this.nowFn();
    if (this.pending.size === 0) {
      return true;
    }
    const batch = this.pending;
    this.pending = new Map();
    this.inFlight = batch;
    try {
      await this.options.store.addUsage([...batch.values()], this.lastFlushAtMs);
      for (const item of batch.values()) {
        const totalKey = `${item.provider}\u0000${item.metric}`;
        this.flushedTotals.set(totalKey, (this.flushedTotals.get(totalKey) ?? 0) + item.amount);
      }
      this.inFlight = new Map();
      return true;
    } catch {
      this.inFlight = new Map();
      this.restore(batch);
      return false;
    }
  }

  private restore(batch: Map<string, UsageIncrement>): void {
    for (const [key, item] of batch) {
      const current = this.pending.get(key);
      this.pending.set(key, { ...item, amount: item.amount + (current?.amount ?? 0) });
    }
  }
}
