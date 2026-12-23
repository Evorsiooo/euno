import type { UsageSource } from "../../contracts";
import type { UsagePreset } from "../usage/presets";
import type { MetricRegistry } from "../usage/registry";
import livekitFree from "./presets/livekit-free.json";

/** Same id as the LiveKit voice transport, so the router counts and checks one source. */
export const LIVEKIT_VOICE_PROVIDER = "livekit";

/**
 * LiveKit's free plan limits participant-minutes a month and people in rooms at once. The people
 * metric is the highest number seen in a UTC day (a high-water mark, see `createVoiceUsageSink`);
 * the preset ships only the minutes limit, and the admin sets one for people at once.
 */
export const LIVEKIT_USAGE_SOURCES: readonly UsageSource[] = [
  { provider: LIVEKIT_VOICE_PROVIDER, metric: "voice.minutes", unit: "minutes", window: "month", label: "Voice minutes" },
  { provider: LIVEKIT_VOICE_PROVIDER, metric: "voice.egress_bytes", unit: "bytes", window: "month", label: "Voice data" },
  { provider: LIVEKIT_VOICE_PROVIDER, metric: "voice.peak_participants", unit: "people", window: "day", label: "Most people in voice at once" },
];

/** Declares what the LiveKit adapter counts. Call once per registry. */
export function declareLiveKitUsage(registry: MetricRegistry): void {
  for (const source of LIVEKIT_USAGE_SOURCES) registry.declare(source);
}

/** Dated LiveKit Build-plan limit. Applied only when an admin asks (ADR 0003). */
export const LIVEKIT_USAGE_PRESETS: readonly UsagePreset[] = [livekitFree] as readonly UsagePreset[];
