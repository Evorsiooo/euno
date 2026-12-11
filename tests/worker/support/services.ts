import { readFileSync } from "node:fs";
import { CLOUDFLARE_USAGE_PRESETS } from "../../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareUsage } from "../../../platform/adapters/cloudflare/usageSources";
import { DAILY_USAGE_PRESETS, declareDailyUsage } from "../../../platform/adapters/daily";
import { LIVEKIT_USAGE_PRESETS, declareLiveKitUsage } from "../../../platform/adapters/livekit";
import { LocalCoordinator, LocalDatabase } from "../../../platform/adapters/local";
import type { SettingsService } from "../../../platform/adapters/settings";
import { MetricRegistry } from "../../../platform/adapters/usage";
import type { AppServices } from "../../../worker/app";
import { createUsageRuntime } from "../../../worker/services";

const MIGRATIONS = ["0002_tidy_goblin_queen.sql", "0004_voice_sessions.sql"].map((file) =>
  readFileSync(new URL(`../../../drizzle/migrations/${file}`, import.meta.url), "utf8"),
);

export function openTestDatabase(): LocalDatabase {
  const db = new LocalDatabase();
  for (const migration of MIGRATIONS) {
    for (const statement of migration.split("--> statement-breakpoint")) db.execRaw(statement);
  }
  return db;
}

/** Real shared wiring on in-memory adapters: SQLite for settings, a local coordinator for counters. */
export function makeServices(
  overrides: Partial<Omit<AppServices, "settings">> = {},
): AppServices & { readonly local: LocalCoordinator; readonly settings: SettingsService } {
  const coordinator = new LocalCoordinator();
  const registry = new MetricRegistry();
  declareCloudflareUsage(registry);
  declareDailyUsage(registry);
  declareLiveKitUsage(registry);
  const usage = createUsageRuntime({
    registry,
    store: coordinator,
    presets: [...CLOUDFLARE_USAGE_PRESETS, ...DAILY_USAGE_PRESETS, ...LIVEKIT_USAGE_PRESETS],
    openDatabase: openTestDatabase,
  });
  return { coordinator, local: coordinator, usage, voice: null, cleanup: null, clientAddress: () => null, ...overrides, settings: usage.settings };
}
