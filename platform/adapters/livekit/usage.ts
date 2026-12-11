import type { UsageSource } from "../../contracts";
import type { MetricRegistry } from "../usage/registry";

/** Same id as the LiveKit voice transport, so the router counts and checks one source. */
export const LIVEKIT_VOICE_PROVIDER = "livekit";

/**
 * LiveKit's free plan caps people in rooms at once, so the metric is the highest number seen in
 * a UTC day (a high-water mark, see `createVoiceUsageSink`). No preset ships: the admin sets a limit.
 */
export const LIVEKIT_USAGE_SOURCES: readonly UsageSource[] = [
  { provider: LIVEKIT_VOICE_PROVIDER, metric: "voice.peak_participants", unit: "people", window: "day", label: "Most people in voice at once" },
];

/** Declares what the LiveKit adapter counts. Call once per registry. */
export function declareLiveKitUsage(registry: MetricRegistry): void {
  for (const source of LIVEKIT_USAGE_SOURCES) registry.declare(source);
}
