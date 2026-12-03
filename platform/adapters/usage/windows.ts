import type { UsageWindow } from "../../contracts";

function assertTimestamp(nowUtcMs: number): void {
  if (!Number.isFinite(nowUtcMs)) {
    throw new RangeError("nowUtcMs must be a finite epoch millisecond timestamp");
  }
}

/** `YYYY-MM-DD` for a day window, `YYYY-MM` for a month window (both UTC). */
export function usageWindowKey(window: UsageWindow, nowUtcMs: number): string {
  assertTimestamp(nowUtcMs);
  const iso = new Date(Math.trunc(nowUtcMs)).toISOString();
  return window === "day" ? iso.slice(0, 10) : iso.slice(0, 7);
}

/** Window keys that are current at `nowUtcMs`, for reading counters. */
export function currentWindowKeys(nowUtcMs: number): { readonly day: string; readonly month: string } {
  return { day: usageWindowKey("day", nowUtcMs), month: usageWindowKey("month", nowUtcMs) };
}
