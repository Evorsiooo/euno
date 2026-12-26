import type { UsagePreset } from "../usage/presets";
import cloudflareD1Free from "./presets/cloudflare-d1-free.json";
import cloudflareRealtimeKitFree from "./presets/cloudflare-realtimekit-free.json";
import cloudflareWorkersFree from "./presets/cloudflare-workers-free.json";

/** Dated Cloudflare free-plan limits. Applied only when an admin asks (ADR 0003). Workers and D1: the Cloudflare host only. */
export const CLOUDFLARE_HOST_PRESETS = [cloudflareWorkersFree, cloudflareD1Free] as readonly UsagePreset[];
/** RealtimeKit voice can be used from any host. */
export const CLOUDFLARE_VOICE_PRESETS = [cloudflareRealtimeKitFree] as readonly UsagePreset[];
export const CLOUDFLARE_USAGE_PRESETS: readonly UsagePreset[] = [...CLOUDFLARE_HOST_PRESETS, ...CLOUDFLARE_VOICE_PRESETS];
