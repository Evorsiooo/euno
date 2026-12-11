import type { UsagePreset } from "../usage/presets";
import cloudflareD1Free from "./presets/cloudflare-d1-free.json";
import cloudflareRealtimeKitFree from "./presets/cloudflare-realtimekit-free.json";
import cloudflareWorkersFree from "./presets/cloudflare-workers-free.json";

/** Dated Cloudflare free-plan limits. Applied only when an admin asks (ADR 0003). */
export const CLOUDFLARE_USAGE_PRESETS: readonly UsagePreset[] = [cloudflareWorkersFree, cloudflareD1Free, cloudflareRealtimeKitFree] as readonly UsagePreset[];
