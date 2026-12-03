import type { UsageLimit, UsageWindow } from "../../contracts";
import cloudflareD1Free from "./presets/cloudflare-d1-free.json";
import cloudflareWorkersFree from "./presets/cloudflare-workers-free.json";
import type { MetricRegistry } from "./registry";
import { DEFAULT_USAGE_SCOPE } from "./UsageEvaluator";

/**
 * A provider's published limits as dated data. Presets are never applied by
 * themselves: an admin picks one, and the resulting limits are ordinary
 * editable settings. Each file carries the official source and the date checked.
 */
export interface UsagePreset {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  readonly checkedOn: string;
  readonly sourceUrl: string;
  /** Soft limit as a percent of the hard limit. */
  readonly softPercent: number;
  readonly limits: readonly { readonly metric: string; readonly window: UsageWindow; readonly hardLimit: number }[];
}

const PRESETS: readonly UsagePreset[] = [cloudflareWorkersFree, cloudflareD1Free] as readonly UsagePreset[];

export function listUsagePresets(): readonly UsagePreset[] {
  return PRESETS;
}

export function findUsagePreset(id: string): UsagePreset | undefined {
  return PRESETS.find((preset) => preset.id === id);
}

/**
 * Turns a preset into limits for `registry`. Throws if the preset names a source
 * the registry does not have or measures it over another window, because the
 * numbers would then be compared against the wrong counters.
 */
export function presetToLimits(preset: UsagePreset, registry: MetricRegistry): readonly UsageLimit[] {
  if (!Number.isFinite(preset.softPercent) || preset.softPercent <= 0 || preset.softPercent > 100) {
    throw new RangeError("Preset softPercent must be above 0 and at most 100");
  }
  return preset.limits.map((entry) => {
    const source = registry.require({ metric: entry.metric, provider: preset.provider });
    if (source.window !== entry.window) {
      throw new RangeError(`Preset window does not match the declared source: ${preset.provider} ${entry.metric}`);
    }
    return {
      scope: DEFAULT_USAGE_SCOPE,
      provider: preset.provider,
      metric: entry.metric,
      softLimit: Math.floor((entry.hardLimit * preset.softPercent) / 100),
      hardLimit: entry.hardLimit,
      enabled: true,
    };
  });
}
