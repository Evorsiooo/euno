import { shippedPlans } from "../usage/planList";
import type { UsagePreset } from "../usage/presets";

/** Dated Cloudflare free-plan limits. Applied only when an admin asks (ADR 0003). Workers and D1: the Cloudflare host only. */
export const CLOUDFLARE_HOST_PRESETS = shippedPlans("cloudflare-workers-free", "cloudflare-d1-free");
/** RealtimeKit voice can be used from any host. */
export const CLOUDFLARE_VOICE_PRESETS = shippedPlans("cloudflare-realtimekit-free");
export const CLOUDFLARE_USAGE_PRESETS: readonly UsagePreset[] = [...CLOUDFLARE_HOST_PRESETS, ...CLOUDFLARE_VOICE_PRESETS];
