import type { UsageSource } from "../../contracts";
import type { MetricRegistry } from "../usage/registry";

/** Provider ids Cloudflare adapters count under. Admin limits for them are matched by these ids. */
export const CLOUDFLARE_WORKERS_PROVIDER = "cloudflare-workers";
export const CLOUDFLARE_D1_PROVIDER = "cloudflare-d1";
/** Same id as the RealtimeKit voice transport, so the router counts and checks one source. */
export const CLOUDFLARE_VOICE_PROVIDER = "cloudflare";

export const CLOUDFLARE_USAGE_SOURCES: readonly UsageSource[] = [
  {
    provider: CLOUDFLARE_WORKERS_PROVIDER,
    metric: "http.requests",
    unit: "requests",
    window: "day",
    label: "Worker requests",
  },
  {
    provider: CLOUDFLARE_D1_PROVIDER,
    metric: "db.rows_read",
    unit: "rows",
    window: "day",
    label: "Database rows read",
  },
  {
    provider: CLOUDFLARE_D1_PROVIDER,
    metric: "db.rows_written",
    unit: "rows",
    window: "day",
    label: "Database rows written",
  },
  {
    provider: CLOUDFLARE_VOICE_PROVIDER,
    metric: "voice.minutes",
    unit: "minutes",
    window: "month",
    label: "Voice minutes",
  },
  {
    provider: CLOUDFLARE_VOICE_PROVIDER,
    metric: "voice.egress_bytes",
    unit: "bytes",
    window: "month",
    label: "Voice data",
  },
];

/** What RealtimeKit voice counts, for a host that is not Cloudflare. Call once per registry. */
export function declareCloudflareVoiceUsage(registry: MetricRegistry): void {
  for (const source of CLOUDFLARE_USAGE_SOURCES) {
    if (source.provider === CLOUDFLARE_VOICE_PROVIDER) registry.declare(source);
  }
}

/** Declares what the Cloudflare adapters count. Call once per registry. */
export function declareCloudflareUsage(registry: MetricRegistry): void {
  for (const source of CLOUDFLARE_USAGE_SOURCES) {
    registry.declare(source);
  }
}
