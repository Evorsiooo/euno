import type { UsageIncrement, UsageReading, UsageStore } from "../../contracts";
import { currentWindowKeys, usageWindowKey } from "./windows";

/** Validates increments the same way for every store. Throws before anything is written. */
export function assertValidIncrements(increments: readonly UsageIncrement[]): void {
  for (const item of increments) {
    if (!Number.isInteger(item.amount) || item.amount < 0) {
      throw new RangeError("Usage increment must be a non-negative whole number");
    }
    if (item.window !== "day" && item.window !== "month") {
      throw new RangeError("Usage window must be day or month");
    }
  }
}

/** In-memory `UsageStore` for tests and single-process use. */
export class MemoryUsageStore implements UsageStore {
  private readonly counters = new Map<string, number>();

  async addUsage(increments: readonly UsageIncrement[], nowUtcMs: number): Promise<void> {
    assertValidIncrements(increments);
    for (const item of increments) {
      const key = [usageWindowKey(item.window, nowUtcMs), item.window, item.provider, item.metric].join("\u0000");
      this.counters.set(key, (this.counters.get(key) ?? 0) + item.amount);
    }
  }

  readCurrentUsage(nowUtcMs: number): Promise<readonly UsageReading[]> {
    const current = currentWindowKeys(nowUtcMs);
    const readings: UsageReading[] = [];
    for (const [key, used] of this.counters) {
      const [windowKey = "", window = "", provider = "", metric = ""] = key.split("\u0000");
      const isCurrent = window === "day" ? windowKey === current.day : windowKey === current.month;
      if (isCurrent && (window === "day" || window === "month")) {
        readings.push({ metric, provider, window, used });
      }
    }
    return Promise.resolve(readings);
  }
}
