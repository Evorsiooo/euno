import type { QuotaMetricKey } from "../../contracts";

/** Ordered list of all tracked quota metrics. */
export const QUOTA_METRIC_KEYS: readonly QuotaMetricKey[] = [
  "d1_reads",
  "d1_writes",
  "r2_class_a",
  "r2_class_b",
  "sfu_egress_bytes",
  "do_requests",
] as const;

const DAILY_METRICS = new Set<QuotaMetricKey>(["d1_reads", "d1_writes", "do_requests"]);

/**
 * Formats a UTC epoch timestamp (ms) into the `YYYY-MM-DD` daily quota window key.
 * Throws a `RangeError` if `nowUtcMs` is not a finite number.
 */
export function getUtcDayWindow(nowUtcMs: number): string {
  if (!Number.isFinite(nowUtcMs)) {
    throw new RangeError("nowUtcMs must be a finite epoch millisecond timestamp");
  }
  return new Date(Math.trunc(nowUtcMs)).toISOString().slice(0, 10);
}

/**
 * Formats a UTC epoch timestamp (ms) into the `YYYY-MM` monthly quota window key.
 * Throws a `RangeError` if `nowUtcMs` is not a finite number.
 */
export function getUtcMonthWindow(nowUtcMs: number): string {
  if (!Number.isFinite(nowUtcMs)) {
    throw new RangeError("nowUtcMs must be a finite epoch millisecond timestamp");
  }
  return new Date(Math.trunc(nowUtcMs)).toISOString().slice(0, 7);
}

/** Returns `true` when `metric` resets daily at 00:00 UTC rather than monthly. */
export function isDailyQuotaMetric(metric: QuotaMetricKey): boolean {
  return DAILY_METRICS.has(metric);
}

/**
 * Resolves the active storage window key (`YYYY-MM-DD` or `YYYY-MM`) for `metric`
 * at the given UTC millisecond timestamp.
 */
export function getMetricWindowKey(metric: QuotaMetricKey, nowUtcMs: number): string {
  return isDailyQuotaMetric(metric) ? getUtcDayWindow(nowUtcMs) : getUtcMonthWindow(nowUtcMs);
}
