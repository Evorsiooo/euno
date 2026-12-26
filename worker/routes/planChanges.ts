import type { PlanRecord, PlanRecords, UsageLimit, UsageSettingsStore, UsageSource } from "../../platform/contracts";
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

type Numbers = PlanRecord["numbers"];

/** Where a counted number gets its name, unit and window. */
export type Sources = { readonly get: (key: { readonly metric: string; readonly provider: string }) => UsageSource | undefined };

const numbersOf = (limits: readonly UsageLimit[]): Numbers => limits.map(({ provider, metric, softLimit, hardLimit }) => ({ provider, metric, softLimit, hardLimit }));

export const recordOf = (plan: UsagePlan): PlanRecord => ({ checkedOn: plan.checkedOn, numbers: numbersOf(plan.limits) });

/** What the admin saw of a plan, sent back with a choice so it cannot land on other numbers. */
export const versionOf = (plan: UsagePlan): string => JSON.stringify(numbersOf(plan.limits));

/**
 * The plans in force, never older than what was taken: when the list cannot be read (or checks are off) the shipped
 * numbers come back, and those must not be offered over newer ones the admin already has.
 */
export function notOlder(plans: readonly UsagePlan[], records: PlanRecords): readonly UsagePlan[] {
  return plans.map((plan) => {
    const record = records[plan.id];
    if (record === undefined || record.checkedOn <= plan.checkedOn) return plan;
    return { ...plan, checkedOn: record.checkedOn, limits: record.numbers.map((n) => ({ ...n, scope: "site", enabled: true })) };
  });
}

/** Whether every number of a plan is the one in force now. */
function inUse(numbers: Numbers, limits: readonly UsageLimit[]): boolean {
  return numbers.every((wanted) =>
    limits.some((l) => l.scope === "site" && l.provider === wanted.provider && l.metric === wanted.metric && l.enabled && l.softLimit === wanted.softLimit && l.hardLimit === wanted.hardLimit),
  );
}

function changesFrom(before: Numbers, plan: UsagePlan, sources: Sources): readonly PlanChange[] {
  return numbersOf(plan.limits).flatMap((now) => {
    // A number the plan did not have before counts as a change from none.
    const was = before.find((entry) => entry.provider === now.provider && entry.metric === now.metric) ?? { softLimit: null, hardLimit: null };
    const source = sources.get(now);
    if (source === undefined) return [];
    const shown = { label: source.label, unit: source.unit, window: source.window };
    const stop = was.hardLimit === now.hardLimit ? [] : [{ ...shown, kind: "stop" as const, from: was.hardLimit, to: now.hardLimit }];
    const warn = was.softLimit === now.softLimit ? [] : [{ ...shown, kind: "warn" as const, from: was.softLimit, to: now.softLimit }];
    return [...stop, ...warn];
  });
}

/** The record to keep for a plan whose numbers are in force and not yet written down as such. */
function newRecord(plan: UsagePlan, record: PlanRecord | undefined, limits: readonly UsageLimit[]): PlanRecord | null {
  const current = recordOf(plan);
  if (inUse(current.numbers, limits)) return JSON.stringify(record?.numbers) === JSON.stringify(current.numbers) ? null : current;
  // Taken before records were kept: the numbers this build ships with.
  const shipped = numbersOf(plan.shippedLimits);
  return record === undefined && inUse(shipped, limits) ? { checkedOn: plan.checkedOn, numbers: shipped } : null;
}

/**
 * Each plan as Admin shows it: whether its numbers are in force, and what changed since the admin last took them. A
 * plan in force is written down here, so a station that took it earlier also hears of a later change.
 */
export async function planViews(
  plans: readonly UsagePlan[],
  limits: readonly UsageLimit[],
  store: UsageSettingsStore,
  sources: Sources,
) {
  const records = await store.loadPlanRecords();
  const found: Record<string, PlanRecord> = {};
  const views = notOlder(plans, records).map((plan) => {
    const { id, name, provider, checkedOn, sourceUrl, limits: now } = plan;
    const facts = { id, name, provider, checkedOn, sourceUrl };
    const used = inUse(numbersOf(now), limits);
    const added = newRecord(plan, records[plan.id], limits);
    if (added !== null) found[plan.id] = added;
    const record = added ?? records[plan.id];
    const changes = used || record === undefined ? [] : changesFrom(record.numbers, plan, sources);
    return { ...facts, version: versionOf(plan), inUse: used, changes };
  });
  // A read must not fail because this note could not be written.
  if (Object.keys(found).length > 0) await store.saveChange({ planRecords: found }).catch(() => undefined);
  return views;
}
