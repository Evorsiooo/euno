import type { UsageSource } from "../../contracts";
import type { UsagePreset } from "../usage/presets";
import type { MetricRegistry } from "../usage/registry";
import dailyFree from "./presets/daily-free.json";

/** Same id as the Daily voice transport, so the router counts and checks one source. */
export const DAILY_VOICE_PROVIDER = "daily";

export const DAILY_USAGE_SOURCES: readonly UsageSource[] = [
  { provider: DAILY_VOICE_PROVIDER, metric: "voice.minutes", unit: "minutes", window: "month", label: "Voice minutes" },
  { provider: DAILY_VOICE_PROVIDER, metric: "voice.egress_bytes", unit: "bytes", window: "month", label: "Voice data" },
];

/** Dated Daily free-plan limits. Applied only when an admin asks (ADR 0003). */
export const DAILY_USAGE_PRESETS: readonly UsagePreset[] = [dailyFree] as readonly UsagePreset[];

/** Declares what the Daily adapter counts. Call once per registry. */
export function declareDailyUsage(registry: MetricRegistry): void {
  for (const source of DAILY_USAGE_SOURCES) registry.declare(source);
}
