/**
 * Free-tier quota accounting and circuit-breaker contracts (ADR 0003).
 *
 * Tracks daily/monthly usage estimates across storage, database, coordinator,
 * and SFU egress so stations shed optional paths or block new uploads before
 * breaching hard provider caps.
 */

export type QuotaMetricKey =
  | "d1_reads"
  | "d1_writes"
  | "r2_class_a"
  | "r2_class_b"
  | "sfu_egress_bytes"
  | "do_requests";

/**
 * Configured ceiling per quota metric.
 * Daily metrics (`d1_reads`, `d1_writes`, `do_requests`) reset at 00:00 UTC;
 * monthly metrics (`r2_class_a`, `r2_class_b`, `sfu_egress_bytes`) reset on
 * the 1st of each UTC month.
 */
export interface QuotaLimits {
  readonly d1_reads: number;
  readonly d1_writes: number;
  readonly r2_class_a: number;
  readonly r2_class_b: number;
  readonly sfu_egress_bytes: number;
  readonly do_requests: number;
}

/** Point-in-time usage counters for the active UTC day and month windows. */
export interface QuotaUsageSnapshot {
  readonly windowDayUtc: string;
  readonly windowMonthUtc: string;
  readonly capturedAtUtcMs: number;
  readonly counts: Readonly<Record<QuotaMetricKey, number>>;
}

export type QuotaCircuitState = "normal" | "warn" | "shed_optional" | "hard_cap";

/** Optional projection parameters for evaluating a candidate mutation against remaining budget. */
export interface QuotaBudgetCheckRequest {
  readonly metric?: QuotaMetricKey;
  readonly delta?: number;
  readonly optional?: boolean;
  readonly nowUtcMs?: number;
}

/** Evaluation outcome returned by `QuotaAccountant.checkBudget` and circuit breakers. */
export interface QuotaGateDecision {
  readonly state: QuotaCircuitState;
  readonly allowed: boolean;
  readonly shedOptional: boolean;
  readonly exceededMetrics: readonly QuotaMetricKey[];
  readonly highestUtilizationRatio: number;
  readonly reason: string | null;
}

/**
 * Strongly consistent quota usage tracker and budget gate.
 * Implementations reject negative increments or surface clear errors on storage failure.
 */
export interface QuotaAccountant {
  recordUsage(metric: QuotaMetricKey, amount: number, nowUtcMs?: number): Promise<void>;
  getSnapshot(nowUtcMs?: number): Promise<QuotaUsageSnapshot>;
  checkBudget(request?: QuotaBudgetCheckRequest): Promise<QuotaGateDecision>;
}
