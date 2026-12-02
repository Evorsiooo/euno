import type {
  QuotaBudgetCheckRequest,
  QuotaCircuitState,
  QuotaGateDecision,
  QuotaLimits,
  QuotaMetricKey,
  QuotaUsageSnapshot,
} from "../../contracts";
import { QUOTA_METRIC_KEYS } from "./quotaWindows";

/** Utilization ratio thresholds (`0..1+`) governing circuit-breaker transitions. */
export interface QuotaCircuitThresholds {
  readonly warnRatio: number;
  readonly shedOptionalRatio: number;
  readonly hardCapRatio: number;
}

/** Default circuit-breaker thresholds (`70%` warn, `85%` shed optional, `100%` hard cap). */
export const DEFAULT_QUOTA_THRESHOLDS: QuotaCircuitThresholds = {
  warnRatio: 0.7,
  shedOptionalRatio: 0.85,
  hardCapRatio: 1.0,
};

/**
 * Verified Cloudflare Free-tier baseline limits (ADR 0003).
 * D1 and DO limits are daily; R2 and Realtime SFU egress (`1,000 GB`) limits are monthly.
 */
export const CLOUDFLARE_FREE_TIER_QUOTA_LIMITS: QuotaLimits = {
  d1_reads: 5_000_000,
  d1_writes: 100_000,
  r2_class_a: 1_000_000,
  r2_class_b: 10_000_000,
  sfu_egress_bytes: 1_000_000_000_000,
  do_requests: 100_000,
};

function validateLimits(limits: QuotaLimits): void {
  for (const key of QUOTA_METRIC_KEYS) {
    const value = limits[key];
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`Quota limit for "${key}" must be a non-negative finite number`);
    }
  }
}

function areThresholdsValid(t: QuotaCircuitThresholds): boolean {
  const allFinite =
    Number.isFinite(t.warnRatio) &&
    Number.isFinite(t.shedOptionalRatio) &&
    Number.isFinite(t.hardCapRatio);
  return (
    allFinite &&
    t.warnRatio > 0 &&
    t.warnRatio <= t.shedOptionalRatio &&
    t.shedOptionalRatio <= t.hardCapRatio
  );
}

function resolveThresholds(overrides?: Partial<QuotaCircuitThresholds>): QuotaCircuitThresholds {
  const resolved: QuotaCircuitThresholds = {
    warnRatio: overrides?.warnRatio ?? DEFAULT_QUOTA_THRESHOLDS.warnRatio,
    shedOptionalRatio: overrides?.shedOptionalRatio ?? DEFAULT_QUOTA_THRESHOLDS.shedOptionalRatio,
    hardCapRatio: overrides?.hardCapRatio ?? DEFAULT_QUOTA_THRESHOLDS.hardCapRatio,
  };
  if (!areThresholdsValid(resolved)) {
    throw new RangeError(
      "Quota circuit thresholds must satisfy 0 < warnRatio <= shedOptionalRatio <= hardCapRatio",
    );
  }
  return resolved;
}

function computeMetricRatio(
  projectedCount: number,
  limit: number,
  hardCapRatio: number,
): number {
  if (limit <= 0) {
    return projectedCount > 0 ? hardCapRatio : 0;
  }
  return projectedCount / limit;
}

function classifyCircuitState(
  highestRatio: number,
  thresholds: QuotaCircuitThresholds,
): QuotaCircuitState {
  if (highestRatio >= thresholds.hardCapRatio) {
    return "hard_cap";
  }
  if (highestRatio >= thresholds.shedOptionalRatio) {
    return "shed_optional";
  }
  if (highestRatio >= thresholds.warnRatio) {
    return "warn";
  }
  return "normal";
}

function formatDecisionReason(
  state: QuotaCircuitState,
  exceededMetrics: readonly QuotaMetricKey[],
  isOptional: boolean,
): string | null {
  if (state === "hard_cap") {
    return `Hard quota ceiling reached for: ${exceededMetrics.join(", ")}`;
  }
  if (state === "shed_optional") {
    return isOptional
      ? "Optional operation shed due to elevated quota utilization"
      : "Elevated quota utilization: optional operations are shed";
  }
  if (state === "warn") {
    return "Quota utilization warning threshold exceeded";
  }
  return null;
}

function scanMetricUtilization(
  limits: QuotaLimits,
  snapshot: QuotaUsageSnapshot,
  request: QuotaBudgetCheckRequest | undefined,
  delta: number,
  hardCapRatio: number,
): { readonly highestUtilizationRatio: number; readonly exceededMetrics: readonly QuotaMetricKey[] } {
  let highestUtilizationRatio = 0;
  const exceededMetrics: QuotaMetricKey[] = [];

  for (const key of QUOTA_METRIC_KEYS) {
    const baseCount = Math.max(0, snapshot.counts[key] ?? 0);
    const projected = request?.metric === key ? baseCount + delta : baseCount;
    const ratio = computeMetricRatio(projected, limits[key], hardCapRatio);
    highestUtilizationRatio = Math.max(highestUtilizationRatio, ratio);
    if (ratio >= hardCapRatio) {
      exceededMetrics.push(key);
    }
  }
  return { highestUtilizationRatio, exceededMetrics };
}

/**
 * Pure circuit-breaker evaluation comparing `QuotaUsageSnapshot` (plus optional
 * projected `delta`) against `QuotaLimits` and `QuotaCircuitThresholds`.
 * Throws `RangeError` on negative/non-finite limits, thresholds, or deltas.
 */
export function evaluateQuotaBudget(
  limits: QuotaLimits,
  snapshot: QuotaUsageSnapshot,
  request?: QuotaBudgetCheckRequest,
  thresholdOverrides?: Partial<QuotaCircuitThresholds>,
): QuotaGateDecision {
  validateLimits(limits);
  const thresholds = resolveThresholds(thresholdOverrides);
  const delta = request?.delta ?? 0;
  if (!Number.isFinite(delta) || delta < 0) {
    throw new RangeError("Quota check delta must be a non-negative finite number");
  }

  const { highestUtilizationRatio, exceededMetrics } = scanMetricUtilization(
    limits,
    snapshot,
    request,
    delta,
    thresholds.hardCapRatio,
  );
  const state = classifyCircuitState(highestUtilizationRatio, thresholds);
  const shedOptional = state === "shed_optional" || state === "hard_cap";
  const isOptional = request?.optional === true;

  return {
    state,
    allowed: state !== "hard_cap" && !(state === "shed_optional" && isOptional),
    shedOptional,
    exceededMetrics,
    highestUtilizationRatio,
    reason: formatDecisionReason(state, exceededMetrics, isOptional),
  };
}

/**
 * Evaluates free-tier quota utilization snapshots to gate optional features
 * and block non-essential writes before provider hard caps are breached.
 */
export class QuotaCircuitBreaker {
  private readonly limits: QuotaLimits;
  private readonly thresholds: QuotaCircuitThresholds;

  constructor(limits: QuotaLimits, thresholds?: Partial<QuotaCircuitThresholds>) {
    validateLimits(limits);
    this.limits = { ...limits };
    this.thresholds = resolveThresholds(thresholds);
  }

  /** Returns the configured per-metric ceilings. */
  getLimits(): QuotaLimits {
    return this.limits;
  }

  /** Returns the resolved ratio thresholds. */
  getThresholds(): QuotaCircuitThresholds {
    return this.thresholds;
  }

  /** Evaluates `snapshot` (and optional candidate `request`) against configured limits. */
  evaluate(
    snapshot: QuotaUsageSnapshot,
    request?: QuotaBudgetCheckRequest,
  ): QuotaGateDecision {
    return evaluateQuotaBudget(this.limits, snapshot, request, this.thresholds);
  }
}
