import { GitHubPlanFeed } from "../platform/adapters/github/GitHubPlanFeed";
import { PLAN_LIST_PATH, newerPlans, parsePlanList, presetToLimits, type MetricRegistry, type UsagePreset } from "../platform/adapters/usage";
import type { PlanFeed } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings";
import { remembered } from "./remembered";
import type { UsagePlan } from "./routes/usage";

export interface PlanSourceDeps {
  /** The plans this build ships that fit the host. */
  readonly built: readonly UsagePreset[];
  readonly registry: MetricRegistry;
  /** The `updates` settings: the same switch, repository and times as the update notice. */
  readonly settings: () => Promise<SettingsOf<"updates">>;
  /** Replaceable for tests. */
  readonly makeFeed?: (options: { repository: string; path: string; timeoutMs: number }) => PlanFeed;
  readonly now?: () => number;
}

/** The plans in force now. With update checks off, or when the list cannot be read, they are the shipped ones. */
export function makePlanSource(deps: PlanSourceDeps): () => Promise<readonly UsagePlan[]> {
  const makeFeed = deps.makeFeed ?? ((options) => new GitHubPlanFeed(options));
  const read = remembered<readonly UsagePreset[]>(deps.now ?? Date.now);

  // The last list that could be read, kept through a failed read.
  let good: readonly UsagePreset[] = [];

  const fetched = async (): Promise<readonly UsagePreset[]> => {
    const settings = await deps.settings();
    if (!settings.checkEnabled) return [];
    const { repository, timeoutMs } = settings;
    const list = await read(repository, settings, async () => {
      const plans = parsePlanList(await makeFeed({ repository, path: PLAN_LIST_PATH, timeoutMs }).latest());
      return plans.length === 0 ? null : plans;
    });
    good = list ?? good;
    return good;
  };

  return async () =>
    newerPlans(deps.built, await fetched(), deps.registry).map((plan) => {
      const shipped = deps.built.find((entry) => entry.id === plan.id) ?? plan;
      const { id, name, provider, checkedOn, sourceUrl } = plan;
      return { id, name, provider, checkedOn, sourceUrl, limits: presetToLimits(plan, deps.registry), shippedLimits: presetToLimits(shipped, deps.registry) };
    });
}
