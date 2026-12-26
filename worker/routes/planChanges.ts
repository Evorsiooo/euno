import type { PlanRecords, UsageLimit, UsageSettingsStore, UsageSource } from "../../platform/contracts";
import type { UsagePlan } from "./usage";

/** One number of a plan that differs from what was last accepted. */
export interface PlanChange {
  readonly label: string;
  readonly unit: string;
  readonly window: string;
  readonly kind: "stop" | "warn";
  readonly from: number | null;
  readonly to: number | null;
}

type Numbers = PlanRecords[string];

/** Where a counted number gets its name, unit and window. */
export type Sources = { readonly get: (key: { readonly metric: string; readonly provider: string }) => UsageSource | undefined };

export const numbersOf = (limits: readonly UsageLimit[]): Numbers => limits.map(({ provider, metric, softLimit, hardLimit }) => ({ provider, metric, softLimit, hardLimit }));

/** Whether every number of a plan is the one in force now. */
function inUse(numbers: Numbers, limits: readonly UsageLimit[]): boolean {
  return numbers.every((wanted) =>
    limits.some((l) => l.scope === "site" && l.provider === wanted.provider && l.metric === wanted.metric && l.enabled && l.softLimit === wanted.softLimit && l.hardLimit === wanted.hardLimit),
  );
}

function changesFrom(before: Numbers, plan: UsagePlan, sources: Sources): readonly PlanChange[] {
  return numbersOf(plan.limits).flatMap((now) => {
    const was = before.find((entry) => entry.provider === now.provider && entry.metric === now.metric);
    const source = sources.get(now);
    if (was === undefined || source === undefined) return [];
    const shown = { label: source.label, unit: source.unit, window: source.window };
    const stop = was.hardLimit === now.hardLimit ? [] : [{ ...shown, kind: "stop" as const, from: was.hardLimit, to: now.hardLimit }];
    const warn = was.softLimit === now.softLimit ? [] : [{ ...shown, kind: "warn" as const, from: was.softLimit, to: now.softLimit }];
    return [...stop, ...warn];
  });
}

/**
 * Each plan as Admin shows it: whether its numbers are in force, and what changed since the admin last took them. A
 * plan in force with no record yet gets one here, so a station that took it earlier also hears of a later change.
 */
export async function planViews(
  plans: readonly UsagePlan[],
  limits: readonly UsageLimit[],
  store: UsageSettingsStore,
  sources: Sources,
) {
  const records = await store.loadPlanRecords();
  const found: Record<string, Numbers> = {};
  const views = plans.map(({ limits: now, shippedLimits, ...facts }) => {
    const current = numbersOf(now);
    const used = inUse(current, limits);
    const taken = used ? current : [numbersOf(shippedLimits)].find((numbers) => inUse(numbers, limits));
    const record = records[facts.id] ?? taken;
    if (records[facts.id] === undefined && taken !== undefined) found[facts.id] = taken;
    const changes = used || record === undefined ? [] : changesFrom(record, { ...facts, limits: now, shippedLimits }, sources);
    return { ...facts, inUse: used, changes };
  });
  if (Object.keys(found).length > 0) await store.saveChange({ planRecords: found });
  return views;
}
