import type { UsageSource } from "../../contracts";
import type { MetricRegistry } from "../usage/registry";

/** Provider ids Cloudflare adapters count under. Admin limits for them are matched by these ids. */
export const CLOUDFLARE_WORKERS_PROVIDER = "cloudflare-workers";
export const CLOUDFLARE_D1_PROVIDER = "cloudflare-d1";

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
];

/** Declares what the Cloudflare adapters count. Call once per registry. */
export function declareCloudflareUsage(registry: MetricRegistry): void {
  for (const source of CLOUDFLARE_USAGE_SOURCES) {
    registry.declare(source);
  }
}
