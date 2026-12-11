import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DRIFT_SERVO_CONFIG,
  DEFAULT_PLAYBACK_CONFIG,
  DEFAULT_TIER_LADDER_CONFIG,
  DEFAULT_TRACK_SELECTION_TUNING,
} from "../../core";
import { SettingsService, SettingsValidationError } from "../../platform/adapters/settings";
import type { Database } from "../../platform/contracts";
import { SETTINGS_GROUPS, SETTINGS_GROUP_KEYS, STUDIO_LEASE_GROUP, VOICE_GROUP } from "../../platform/settings";
import { openTestDatabase } from "../worker/support/services";

const T0 = 1_700_000_000_000;

describe("settings groups", () => {
  it("accept their own seed defaults", () => {
    for (const key of SETTINGS_GROUP_KEYS) {
      expect(SETTINGS_GROUPS[key].schema.safeParse(SETTINGS_GROUPS[key].defaults).success, key).toBe(true);
    }
  });

  it("take their seeds from the code that used to hold the numbers", () => {
    expect(SETTINGS_GROUPS.playback.defaults.preloadLeadMs).toBe(DEFAULT_PLAYBACK_CONFIG.preloadLeadMs);
    expect(SETTINGS_GROUPS.driftServo.defaults.deadbandMs).toBe(DEFAULT_DRIFT_SERVO_CONFIG.deadbandMs);
    expect(SETTINGS_GROUPS.deviceTiers.defaults.stepUpCooldownMs).toBe(DEFAULT_TIER_LADDER_CONFIG.stepUpCooldownMs);
    expect(SETTINGS_GROUPS.trackSelection.defaults.energyGapFactor).toBe(DEFAULT_TRACK_SELECTION_TUNING.energyGapFactor);
    expect(VOICE_GROUP.defaults).toMatchObject({ prepareAtPercent: 70, autoSwitch: true, priority: ["cloudflare", "daily", "livekit"] });
  });

  it("reject unknown fields, wrong types, out-of-range values and broken relations", () => {
    const lease = STUDIO_LEASE_GROUP;
    expect(lease.schema.safeParse({ ...lease.defaults, extra: 1 }).success).toBe(false);
    expect(lease.schema.safeParse({ ...lease.defaults, minTtlSeconds: "5" }).success).toBe(false);
    expect(lease.schema.safeParse({ ...lease.defaults, minTtlSeconds: 0 }).success).toBe(false);
    expect(lease.schema.safeParse({ ...lease.defaults, defaultTtlSeconds: 400 }).success).toBe(false);
    expect(SETTINGS_GROUPS.driftServo.schema.safeParse({ ...SETTINGS_GROUPS.driftServo.defaults, standardRateMin: 1, standardRateMax: 1 }).success).toBe(true);
    expect(SETTINGS_GROUPS.transitions.schema.safeParse({ ...SETTINGS_GROUPS.transitions.defaults, minTempoRatio: 1, maxTempoRatio: 1 }).success).toBe(true);
    expect(SETTINGS_GROUPS.voiceBed.schema.safeParse({ ...SETTINGS_GROUPS.voiceBed.defaults, closeThresholdDb: -10, openThresholdDb: -20 }).success).toBe(false);
    expect(SETTINGS_GROUPS.security.schema.safeParse({ pbkdf2Iterations: 200_000, pbkdf2MaxAcceptedIterations: 100_000 }).success).toBe(false);
    expect(VOICE_GROUP.schema.safeParse({ ...VOICE_GROUP.defaults, priority: ["Cloudflare"] }).success).toBe(false);
    expect(VOICE_GROUP.schema.safeParse({ ...VOICE_GROUP.defaults, priority: ["a", "a"] }).success).toBe(false);
    expect(VOICE_GROUP.schema.safeParse({ ...VOICE_GROUP.defaults, prepareAtPercent: 101 }).success).toBe(false);
    expect(SETTINGS_GROUPS.rateLimits.schema.safeParse({ ...SETTINGS_GROUPS.rateLimits.defaults, "admin.ping": { maxRequests: 0, windowSeconds: 60 } }).success).toBe(false);
  });
});

describe("SettingsService", () => {
  it("gives the seed defaults until something is saved, then the saved values", async () => {
    const db = openTestDatabase();
    const service = new SettingsService(db, { nowFn: () => T0 });
    expect(await service.get("studioLease")).toEqual(STUDIO_LEASE_GROUP.defaults);
    const saved = await service.save("studioLease", { minTtlSeconds: 10, maxTtlSeconds: 120, defaultTtlSeconds: 45 });
    expect(saved.defaultTtlSeconds).toBe(45);
    expect(await service.get("studioLease")).toMatchObject({ defaultTtlSeconds: 45 });
    // A second instance (another isolate) sees the saved value from the database.
    expect(await new SettingsService(db, { nowFn: () => T0 }).get("studioLease")).toMatchObject({ maxTtlSeconds: 120 });
  });

  it("rejects a bad save without writing anything", async () => {
    const db = openTestDatabase();
    const service = new SettingsService(db);
    await expect(service.save("studioLease", { minTtlSeconds: 0 })).rejects.toBeInstanceOf(SettingsValidationError);
    await expect(service.save("studioLease", "nope")).rejects.toBeInstanceOf(SettingsValidationError);
    const rows = await db.query("SELECT key FROM app_settings WHERE key LIKE 'settings.%'");
    expect(rows.rows).toHaveLength(0);
  });

  it("fills fields added later from the defaults and ignores damaged or out-of-range rows", async () => {
    const db = openTestDatabase();
    const logs: string[] = [];
    const service = new SettingsService(db, { nowFn: () => T0, log: (d) => logs.push(d) });
    const put = (key: string, json: string) =>
      db.execute("INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)", [`settings.${key}`, json, T0]);
    await put("studioLease", JSON.stringify({ defaultTtlSeconds: 20 }));
    await put("voice", "{not json");
    await put("loudness", JSON.stringify({ targetLufs: 99 }));
    expect(await service.get("studioLease")).toEqual({ ...STUDIO_LEASE_GROUP.defaults, defaultTtlSeconds: 20 });
    expect(await service.get("voice")).toEqual(VOICE_GROUP.defaults);
    expect(await service.get("loudness")).toEqual(SETTINGS_GROUPS.loudness.defaults);
    expect(logs.filter((l) => l.includes("damaged"))).toHaveLength(2);
    expect(logs.join(" ")).not.toContain("99");
  });

  it("caches for server.settingsCacheSeconds, and a save on one instance applies there at once", async () => {
    const db = openTestDatabase();
    let now = T0;
    const a = new SettingsService(db, { nowFn: () => now });
    const b = new SettingsService(db, { nowFn: () => now });
    expect((await a.get("studioLease")).defaultTtlSeconds).toBe(30);
    await b.save("studioLease", { ...STUDIO_LEASE_GROUP.defaults, defaultTtlSeconds: 60 });
    expect((await a.get("studioLease")).defaultTtlSeconds).toBe(30);
    now += 29_000;
    expect((await a.get("studioLease")).defaultTtlSeconds).toBe(30);
    now += 2_000;
    expect((await a.get("studioLease")).defaultTtlSeconds).toBe(60);
    // The cache time itself is a setting.
    await a.save("server", { ...SETTINGS_GROUPS.server.defaults, settingsCacheSeconds: 1 });
    await b.save("studioLease", { ...STUDIO_LEASE_GROUP.defaults, defaultTtlSeconds: 90 });
    now += 1_500;
    expect((await a.get("studioLease")).defaultTtlSeconds).toBe(90);
  });

  it("refuses rate limits and password rounds low enough to lock people out", () => {
    const limits = SETTINGS_GROUPS.rateLimits;
    const tooLow = { ...limits.defaults, "admin.settings.write": { maxRequests: 1, windowSeconds: 86_400 } };
    expect(limits.schema.safeParse(tooLow).success).toBe(false);
    expect(SETTINGS_GROUPS.security.schema.safeParse({ pbkdf2Iterations: 1, pbkdf2MaxAcceptedIterations: 1 }).success).toBe(false);
    expect(SETTINGS_GROUPS.security.schema.safeParse(SETTINGS_GROUPS.security.defaults).success).toBe(true);
  });

  it("gives up on a settings read that hangs and keeps the last values", async () => {
    vi.useFakeTimers();
    try {
      const db = openTestDatabase();
      const hung: Database = {
        query: () => new Promise(() => undefined),
        execute: (sql, params) => db.execute(sql, params),
        batch: (statements) => db.batch(statements),
        maxBatchSize: db.maxBatchSize,
      };
      const logs: string[] = [];
      const service = new SettingsService(hung, { log: (l) => logs.push(l) });
      const pending = service.get("studioLease");
      await vi.advanceTimersByTimeAsync(SETTINGS_GROUPS.server.defaults.settingsReadTimeoutMs + 10);
      expect((await pending).defaultTtlSeconds).toBe(30);
      expect(logs).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a failed save without changing the values in use", async () => {
    const db = openTestDatabase();
    const failing: Database = {
      query: (sql, params) => db.query(sql, params),
      execute: () => Promise.reject(new Error("write failed")),
      batch: (statements) => db.batch(statements),
      maxBatchSize: db.maxBatchSize,
    };
    const service = new SettingsService(failing);
    await expect(service.save("studioLease", { ...STUDIO_LEASE_GROUP.defaults, defaultTtlSeconds: 60 })).rejects.toThrow();
    expect((await service.get("studioLease")).defaultTtlSeconds).toBe(30);
  });

  it("keeps the last known values when the database cannot be read, and peek never waits", async () => {
    const db = openTestDatabase();
    const logs: string[] = [];
    let now = T0;
    let broken = false;
    const flaky: Database = {
      query: (sql, params) => (broken ? Promise.reject(new Error("db down: secret detail")) : db.query(sql, params)),
      execute: (sql, params) => db.execute(sql, params),
      batch: (statements) => db.batch(statements),
      maxBatchSize: db.maxBatchSize,
    };
    const service = new SettingsService(flaky, { nowFn: () => now, log: (d) => logs.push(d) });
    expect(service.peek("studioLease")).toEqual(STUDIO_LEASE_GROUP.defaults);
    await service.save("studioLease", { ...STUDIO_LEASE_GROUP.defaults, defaultTtlSeconds: 77 });
    expect((await service.get("studioLease")).defaultTtlSeconds).toBe(77);
    broken = true;
    now += 60_000;
    expect((await service.get("studioLease")).defaultTtlSeconds).toBe(77);
    expect(service.peek("studioLease").defaultTtlSeconds).toBe(77);
    expect(logs).toEqual(["settings could not be read; keeping the last known values"]);
  });

  it("shares one read between concurrent callers", async () => {
    const db = openTestDatabase();
    const query = vi.spyOn(db, "query");
    const service = new SettingsService(db, { nowFn: () => T0 });
    await Promise.all([service.get("voice"), service.get("server"), service.getAll()]);
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe("accounts settings", () => {
  it("start from the seed rules and keep the minimums at or below the maximums", () => {
    const { schema, defaults } = SETTINGS_GROUPS.accounts;
    expect(schema.safeParse(defaults).success).toBe(true);
    expect(schema.safeParse({ ...defaults, passwordMinLength: 200, passwordMaxLength: 100 }).success).toBe(false);
    expect(schema.safeParse({ ...defaults, usernameMinLength: 20, usernameMaxLength: 10 }).success).toBe(false);
    expect(schema.safeParse({ ...defaults, resetCodeLifetimeSeconds: 5 }).success).toBe(false);
  });
});
