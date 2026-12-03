import { DEFAULT_USAGE_SETTINGS, MetricRegistry } from "../../platform/adapters/usage";
import type { UsageLimit, UsageSettings } from "../../platform/contracts";

export const T0 = Date.UTC(2026, 5, 10, 12, 0, 0);
export const source = (metric: string, provider: string, window: "day" | "month" = "day") =>
  ({ metric, provider, unit: "units", window, label: `${provider} ${metric}` }) as const;
export const limit = (overrides: Partial<UsageLimit> = {}): UsageLimit => ({
  scope: "site", provider: "db-a", metric: "db.rows_written", softLimit: 80, hardLimit: 100, enabled: true, ...overrides,
});
export const settings = (overrides: Partial<UsageSettings> = {}): UsageSettings => ({ ...DEFAULT_USAGE_SETTINGS, ...overrides });

export function makeRegistry(): MetricRegistry {
  const registry = new MetricRegistry();
  registry.declare(source("db.rows_written", "db-a"));
  registry.declare(source("voice.minutes", "voice-a", "month"));
  return registry;
}

