import type { UsageSource } from "../../contracts";
import type { MetricRegistry } from "./registry";

/**
 * What Euno counts that is not tied to one cloud: its own calls to storage, the libSQL database, the requests an
 * always-on server answers, and the Cloudflare coordinator. All are estimates of what a provider bills; no limit
 * is shipped for any of them.
 */
export const STORAGE_PROVIDER = "object-storage";
export const LIBSQL_PROVIDER = "libsql";
export const NODE_PROVIDER = "node";
export const DURABLE_OBJECTS_PROVIDER = "cloudflare-durable-objects";

export const STORAGE_USAGE_SOURCES: readonly UsageSource[] = [
  { provider: STORAGE_PROVIDER, metric: "storage.writes", unit: "operations", window: "month", label: "Storage upload links" },
  { provider: STORAGE_PROVIDER, metric: "storage.reads", unit: "operations", window: "month", label: "Storage reads by the app" },
];

export const LIBSQL_USAGE_SOURCES: readonly UsageSource[] = [
  { provider: LIBSQL_PROVIDER, metric: "db.rows_read", unit: "rows", window: "month", label: "Database rows returned" },
  { provider: LIBSQL_PROVIDER, metric: "db.rows_written", unit: "rows", window: "month", label: "Database rows changed" },
];

export const NODE_USAGE_SOURCES: readonly UsageSource[] = [{ provider: NODE_PROVIDER, metric: "http.requests", unit: "requests", window: "day", label: "Requests" }];

export const DURABLE_OBJECTS_USAGE_SOURCES: readonly UsageSource[] = [
  { provider: DURABLE_OBJECTS_PROVIDER, metric: "http.requests", unit: "requests", window: "day", label: "Coordinator calls" },
  { provider: DURABLE_OBJECTS_PROVIDER, metric: "db.rows_written", unit: "rows", window: "day", label: "Coordinator rows written" },
];

export function declareUsage(registry: MetricRegistry, sources: readonly UsageSource[]): void {
  for (const source of sources) registry.declare(source);
}
