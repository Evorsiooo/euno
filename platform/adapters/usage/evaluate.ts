import type { UsageDecision, UsageKey, UsageState, UsageLimit, UsageSettings } from "../../contracts";

export interface EvaluateInput extends UsageKey {
  readonly settings: UsageSettings;
  readonly limit: UsageLimit | undefined;
  readonly used: number;
  readonly amount: number;
  readonly optional: boolean;
}

function reached(projected: number, limit: number | null): boolean {
  return limit !== null && projected >= limit;
}

function classify(projected: number, soft: number | null, hard: number | null): UsageState {
  if (reached(projected, hard)) {
    return "hard";
  }
  return reached(projected, soft) ? "soft" : "ok";
}

/**
 * Pure decision for one source. A limit is reached when `used + amount` is at
 * or above it, so a hard limit of 0 refuses everything and an exact fit is the
 * last allowed action only if it stays below the limit.
 *
 * - Master switch off, or the limit switched off: nothing is enforced.
 * - Hard limit reached: refused.
 * - Soft limit reached: optional paths are shed, unless protection is off.
 */
export function evaluateUsage(input: EvaluateInput): UsageDecision {
  const { settings, limit } = input;
  const softLimit = limit?.softLimit ?? null;
  const hardLimit = limit?.hardLimit ?? null;
  const state = classify(input.used + input.amount, softLimit, hardLimit);
  const enforced = settings.limitsEnabled && limit !== undefined && limit.enabled;
  const shedOptional = enforced && settings.protectionEnabled && state !== "ok";
  const refused = enforced && state === "hard";
  return {
    metric: input.metric,
    provider: input.provider,
    state,
    allowed: !refused && !(input.optional && shedOptional),
    shedOptional,
    enforced,
    used: input.used,
    softLimit,
    hardLimit,
  };
}
