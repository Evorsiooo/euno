import type { UsageCheckRequest, UsageDecision, UsageSource } from "../platform/contracts";
import { logError } from "./http/log";
import type { UsageRuntime } from "./services";

/** What a piece of optional work is about to cost, by metric name. */
export type UsageCosts = Readonly<Record<string, number>>;

export interface UsageGateDeps {
  readonly sources: () => readonly Pick<UsageSource, "metric" | "provider">[];
  readonly check: (request: UsageCheckRequest) => Promise<UsageDecision>;
}

/**
 * True when optional work should be left out or refused: it would pass a limit, or usage is high enough to shed.
 * Only for work the station runs without (uploads, pictures, history, recordings). Playback, sign-in and health
 * never ask. When the limits cannot be read the answer is no, so a broken store never stops the station.
 */
export async function overLimit(deps: UsageGateDeps, costs: UsageCosts): Promise<boolean> {
  try {
    for (const { metric, provider } of deps.sources()) {
      const amount = costs[metric];
      if (amount === undefined) continue;
      if (!(await deps.check({ metric, provider, amount, optional: true })).allowed) return true;
    }
  } catch (error) {
    logError("usage_check_error", error);
  }
  return false;
}

export const usageGate = (usage: UsageRuntime) => (costs: UsageCosts): Promise<boolean> => overLimit({ sources: () => usage.registry.list(), check: (request) => usage.evaluator.check(request) }, costs);
