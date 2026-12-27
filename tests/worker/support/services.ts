import { SqlScheduleStore } from "../../../platform/adapters/schedule";
import type { Database } from "../../../platform/contracts";
import type { ScheduleRuntime } from "../../../worker/routes/schedule";
import { readdirSync, readFileSync } from "node:fs";
import { CLOUDFLARE_USAGE_PRESETS } from "../../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareUsage } from "../../../platform/adapters/cloudflare/usageSources";
import { DAILY_USAGE_PRESETS, declareDailyUsage } from "../../../platform/adapters/daily";
import { LIVEKIT_USAGE_PRESETS, declareLiveKitUsage } from "../../../platform/adapters/livekit";
import { LocalCoordinator, LocalDatabase } from "../../../platform/adapters/local";
import type { SettingsService } from "../../../platform/adapters/settings";
import { MetricRegistry } from "../../../platform/adapters/usage";
import type { AppServices } from "../../../worker/app";
import { createUsageRuntime } from "../../../worker/services";

const MIGRATIONS_DIR = new URL("../../../drizzle/migrations/", import.meta.url);
/** Every migration, oldest first: the same schema a real install ends up with. */
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(new URL(name, MIGRATIONS_DIR), "utf8"));

/** Puts these people on a show that never ends, for tests of the studio that are not about time slots. */
export async function scheduleAlways(services: { readonly usage: { readonly database: Database } }, ...djIds: readonly string[]): Promise<void> {
  const store = new SqlScheduleStore(services.usage.database);
  for (let day = 0; day < 7; day += 1) {
    const show = { id: `always-${day}`, title: "Always", description: "", djIds, startDate: `2024-01-0${day + 1}`, startTime: "00:00", durationMinutes: 1_440, repeat: "weekly" as const, untilDate: null, skipDates: [], playlistId: null, createdAtUtcMs: 0 };
    if (!(await store.save(show, (await store.read()).revision))) throw new Error("the test show was not saved");
  }
}

/** For route tests with no schedule behind them: everyone is on air time. */
export const openSlot = () => ({ slot: () => Promise.resolve({ nowUtcMs: 0, timeZone: "UTC", open: true, slot: { showId: "s", title: "Always", startUtcMs: 0, endUtcMs: 9e15, opensAtUtcMs: 0, closesAtUtcMs: 9e15 }, warnMinutes: 0 }), sharesShow: () => Promise.resolve(true) }) as unknown as ScheduleRuntime;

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
    // No test reaches the internet: the plans are the shipped ones.
    makePlanFeed: () => ({ latest: () => Promise.resolve(null) }),
  });
  return { coordinator, local: coordinator, usage, voice: null, cleanup: null, clientAddress: () => null, ...overrides, settings: usage.settings };
}

/** Adds an account to the services' database, so a signed session for it passes the account re-check. */
export async function seedUser(
  services: Pick<AppServices, "usage">,
  id: string,
  role: "admin" | "dj" | "listener",
  channels: "all" | readonly string[] = role === "admin" ? "all" : ["default"],
): Promise<void> {
  await services.usage.database.execute(
    "INSERT INTO users (id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms) VALUES (?, ?, ?, ?, ?, 0, 0)",
    [id, id, "x", role, JSON.stringify(channels)],
  );
}
