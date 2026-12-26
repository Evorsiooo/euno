import { z } from "zod";
import type { UsageLimit } from "../../contracts";
import shipped from "./plans.json";
import { presetToLimits, type UsagePreset } from "./presets";
import type { MetricRegistry } from "./registry";

/** Where a station reads newer numbers from: this file on the repository's `main` branch. Older installs depend on the path. */
export const PLAN_LIST_PATH = "platform/adapters/usage/plans.json";

const planSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(100),
  provider: z.string().min(1).max(64),
  checkedOn: z.iso.date(),
  sourceUrl: z.url({ protocol: /^https$/ }).max(500),
  softPercent: z.number().int().min(1).max(100),
  limits: z
    .array(z.object({ metric: z.string().min(1).max(64), window: z.enum(["day", "month"]), hardLimit: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }))
    .min(1)
    .max(20),
});

const listSchema = z.object({ plans: z.array(z.unknown()).max(100) });

/** The plans in a list from outside. An entry that does not read as a plan is left out; anything else gives none. */
export function parsePlanList(value: unknown): readonly UsagePreset[] {
  const list = listSchema.safeParse(value);
  if (!list.success) return [];
  return list.data.plans.flatMap((entry) => {
    const plan = planSchema.safeParse(entry);
    return plan.success ? [plan.data] : [];
  });
}

/** The plans this build ships with. */
export function shippedPlans(...ids: readonly string[]): readonly UsagePreset[] {
  const all = parsePlanList(shipped);
  return ids.map((id) => {
    const plan = all.find((entry) => entry.id === id);
    if (plan === undefined) throw new Error(`No such plan: ${id}`);
    return plan;
  });
}

function fits(plan: UsagePreset, registry: MetricRegistry): readonly UsageLimit[] | null {
  try {
    return presetToLimits(plan, registry);
  } catch {
    return null;
  }
}

/**
 * The plans in force: each shipped one, replaced by the fetched one of the same id when that was checked no earlier
 * and names things this build counts. A fetched plan can never add a plan or move one to another provider.
 */
export function newerPlans(built: readonly UsagePreset[], fetched: readonly UsagePreset[], registry: MetricRegistry): readonly UsagePreset[] {
  return built.map((plan) => {
    const other = fetched.find((entry) => entry.id === plan.id);
    const usable = other !== undefined && other.provider === plan.provider && other.checkedOn >= plan.checkedOn && fits(other, registry) !== null;
    return usable ? other : plan;
  });
}
