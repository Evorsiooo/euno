import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CloudflareD1Database } from "../../platform/adapters/cloudflare/D1Database";
import { CLOUDFLARE_USAGE_PRESETS } from "../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareUsage } from "../../platform/adapters/cloudflare/usageSources";
import { LocalDatabase } from "../../platform/adapters/local";
import {
  BatchedUsageRecorder,
  CachedUsageEvaluator,
  DEFAULT_USAGE_SETTINGS,
  MemoryUsageSettingsStore,
  MemoryUsageStore,
  MetricRegistry,
  SqlUsageSettingsStore,
  findUsagePreset,
  presetToLimits,
} from "../../platform/adapters/usage";
import type { UsageLimit, UsageSettingsStore, UsageStore } from "../../platform/contracts";
import { T0, limit, makeRegistry, settings } from "./usageHelpers";

function settingsStoreCases(): readonly { name: string; make: () => UsageSettingsStore }[] {
  const migration = readFileSync(new URL("../../drizzle/migrations/0002_tidy_goblin_queen.sql", import.meta.url), "utf8");
  return [
    { name: "MemoryUsageSettingsStore", make: () => new MemoryUsageSettingsStore() },
    {
      name: "SqlUsageSettingsStore (real migration on SQLite)",
      make: () => {
        const db = new LocalDatabase();
        for (const statement of migration.split("--> statement-breakpoint")) db.execRaw(statement);
        return new SqlUsageSettingsStore(db, () => T0);
      },
    },
  ];
}

describe.each(settingsStoreCases())("$name", ({ make }) => {
  it("starts empty: no settings and no limits", async () => {
    const store = make();
    expect(await store.loadSettings()).toBeNull();
    expect(await store.listLimits()).toEqual([]);
  });

  it("saves settings and limits together, updates in place, and deletes", async () => {
    const store = make();
    await store.saveChange({
      settings: settings({ limitsEnabled: false, cacheSeconds: 5 }),
      upsertLimits: [limit(), limit({ provider: "db-b", softLimit: null, hardLimit: 9, enabled: false })],
    });
    expect(await store.loadSettings()).toEqual(settings({ limitsEnabled: false, cacheSeconds: 5 }));
    expect(await store.listLimits()).toEqual([limit(), limit({ provider: "db-b", softLimit: null, hardLimit: 9, enabled: false })]);
    await store.saveChange({ upsertLimits: [limit({ hardLimit: 200 })], deleteLimits: [{ scope: "site", provider: "db-b", metric: "db.rows_written" }] });
    expect(await store.listLimits()).toEqual([limit({ hardLimit: 200 })]);
    expect((await store.loadSettings())?.cacheSeconds).toBe(5);
  });

  it("refuses a change that is too big for one atomic batch and applies nothing", async () => {
    const store = make();
    const many = Array.from({ length: 101 }, (_, i) => limit({ metric: `a.m${i}` }));
    await expect(store.saveChange({ upsertLimits: many })).rejects.toThrow(RangeError);
    expect(await store.listLimits()).toEqual([]);
    await store.saveChange({ upsertLimits: many.slice(0, 100) });
    expect(await store.listLimits()).toHaveLength(100);
  });

  it("rejects invalid values and applies nothing from that change", async () => {
    const store = make();
    await store.saveChange({ upsertLimits: [limit()] });
    const bad: UsageLimit[] = [
      limit({ softLimit: 101 }), limit({ hardLimit: -1 }), limit({ hardLimit: 1.5 }), limit({ softLimit: Number.NaN }), limit({ provider: " " }),
    ];
    for (const entry of bad) {
      await expect(store.saveChange({ settings: settings({ cacheSeconds: 1 }), upsertLimits: [limit({ hardLimit: 5 }), entry] })).rejects.toThrow();
    }
    for (const badSettings of [settings({ cacheSeconds: -1 }), settings({ flushIntervalSeconds: 0 }), settings({ cacheSeconds: 1.5 }), settings({ cacheSeconds: 90_000 })]) {
      await expect(store.saveChange({ settings: badSettings })).rejects.toThrow();
    }
    expect(await store.listLimits()).toEqual([limit()]);
    expect(await store.loadSettings()).toBeNull();
  });
});

describe("CachedUsageEvaluator", () => {
  function setup(cacheSeconds = 30) {
    let now = T0;
    const store = new MemoryUsageStore();
    const settingsStore = new MemoryUsageSettingsStore();
    let loads = 0;
    const counting: UsageStore = { addUsage: (i, a) => store.addUsage(i, a), readCurrentUsage: (a) => { loads += 1; return store.readCurrentUsage(a); } };
    const registry = makeRegistry();
    const recorder = new BatchedUsageRecorder({ registry, store: counting, flushIntervalMs: () => 0, nowFn: () => now });
    const evaluator = new CachedUsageEvaluator({ registry, store: counting, settingsStore, recorder, nowFn: () => now });
    return { evaluator, store, settingsStore, recorder, advance: (ms: number) => { now += ms; }, loads: () => loads, cacheSeconds };
  }
  const key = { metric: "db.rows_written", provider: "db-a" };

  it("ships with no limits: everything is allowed and nothing is enforced", async () => {
    const { evaluator, store } = setup();
    await store.addUsage([{ ...key, window: "day", amount: 1e9 }], T0);
    expect(await evaluator.check(key)).toMatchObject({ state: "ok", allowed: true, enforced: false, used: 1e9, softLimit: null, hardLimit: null });
  });

  it("answers per provider and metric: one source over its limit does not affect another", async () => {
    const { evaluator, store, settingsStore } = setup();
    await settingsStore.saveChange({ upsertLimits: [limit({ hardLimit: 10, softLimit: 5 })] });
    await store.addUsage([{ ...key, window: "day", amount: 10 }, { metric: "voice.minutes", provider: "voice-a", window: "month", amount: 1 }], T0);
    expect(await evaluator.check(key)).toMatchObject({ state: "hard", allowed: false });
    expect(await evaluator.check({ metric: "voice.minutes", provider: "voice-a" })).toMatchObject({ state: "ok", allowed: true });
    await expect(evaluator.check({ metric: "voice.minutes", provider: "nobody" })).rejects.toThrow("not declared");
  });

  it("adds this process's unflushed counts and the amount about to be used", async () => {
    const { evaluator, settingsStore, recorder } = setup();
    await settingsStore.saveChange({ upsertLimits: [limit({ hardLimit: 10, softLimit: 5 })] });
    recorder.recordUsage("db.rows_written", "db-a", 4);
    expect(await evaluator.check(key)).toMatchObject({ state: "ok", used: 4 });
    expect(await evaluator.check({ ...key, amount: 1 })).toMatchObject({ state: "soft", used: 4 });
    await expect(evaluator.check({ ...key, amount: -1 })).rejects.toThrow(RangeError);
  });

  it("keeps counting what this process flushed after the snapshot was loaded", async () => {
    const { evaluator, settingsStore, recorder } = setup();
    await settingsStore.saveChange({ upsertLimits: [limit({ hardLimit: 100, softLimit: 80 })] });
    expect((await evaluator.check(key)).used).toBe(0);
    recorder.recordUsage("db.rows_written", "db-a", 50);
    await recorder.flush();
    expect((await evaluator.check(key)).used).toBe(50);
    recorder.recordUsage("db.rows_written", "db-a", 5);
    expect((await evaluator.check(key)).used).toBe(55);
    evaluator.invalidate();
    expect((await evaluator.check(key)).used).toBe(55);
    recorder.recordUsage("db.rows_written", "db-a", 1);
    await recorder.flush();
    expect((await evaluator.check(key)).used).toBe(56);
  });

  it("does not hit a failing store on every call while it serves the last good data", async () => {
    let reads = 0;
    let broken = false;
    let now = T0;
    const store = new MemoryUsageStore();
    const evaluator = new CachedUsageEvaluator({
      registry: makeRegistry(),
      store: { addUsage: (i, a) => store.addUsage(i, a), readCurrentUsage: (a) => { reads += 1; return broken ? Promise.reject(new Error("down")) : store.readCurrentUsage(a); } },
      settingsStore: new MemoryUsageSettingsStore(),
      nowFn: () => now,
    });
    await evaluator.check(key);
    broken = true;
    now += 31_000;
    for (let i = 0; i < 5; i += 1) await evaluator.check(key);
    expect(reads).toBe(2);
    now += 31_000;
    await evaluator.check(key);
    expect(reads).toBe(3);
  });

  it("caches settings and counters for the admin-set time, and invalidate() reloads at once", async () => {
    const { evaluator, settingsStore, advance, loads } = setup();
    await settingsStore.saveChange({ settings: settings({ cacheSeconds: 30 }) });
    await evaluator.check(key);
    await evaluator.check(key);
    expect(loads()).toBe(1);
    advance(29_999);
    await evaluator.check(key);
    expect(loads()).toBe(1);
    advance(1);
    await evaluator.check(key);
    expect(loads()).toBe(2);
    evaluator.invalidate();
    await evaluator.check(key);
    expect(loads()).toBe(3);
    await settingsStore.saveChange({ settings: settings({ cacheSeconds: 0 }) });
    evaluator.invalidate();
    await evaluator.check(key);
    await evaluator.check(key);
    expect(loads()).toBe(5);
  });

  it("shares one load between concurrent callers and keeps the last good data when a reload fails", async () => {
    const { evaluator, settingsStore, advance, loads } = setup();
    await Promise.all([evaluator.check(key), evaluator.check(key), evaluator.overview()]);
    expect(loads()).toBe(1);
    await settingsStore.saveChange({ upsertLimits: [limit()] });
    const failing = new CachedUsageEvaluator({
      registry: makeRegistry(),
      store: { addUsage: () => Promise.resolve(), readCurrentUsage: () => Promise.reject(new Error("down")) },
      settingsStore,
    });
    await expect(failing.check(key)).rejects.toThrow("down");
    let broken = false;
    let now = T0;
    const store = new MemoryUsageStore();
    const sometimes = new CachedUsageEvaluator({
      registry: makeRegistry(),
      store: { addUsage: (i, a) => store.addUsage(i, a), readCurrentUsage: (a) => (broken ? Promise.reject(new Error("down")) : store.readCurrentUsage(a)) },
      settingsStore,
      nowFn: () => now,
    });
    expect((await sometimes.check(key)).hardLimit).toBe(100);
    broken = true;
    now += 60_000;
    expect((await sometimes.check(key)).hardLimit).toBe(100);
    advance(0);
  });

  it("overview lists every declared source with its decision and the settings in force", async () => {
    const { evaluator, settingsStore } = setup();
    await settingsStore.saveChange({ settings: settings({ protectionEnabled: false }) });
    const overview = await evaluator.overview();
    expect(overview.settings.protectionEnabled).toBe(false);
    expect(overview.rows.map((r) => `${r.source.provider}/${r.source.metric}`)).toEqual(["db-a/db.rows_written", "voice-a/voice.minutes"]);
    expect(evaluator.cachedSettings().protectionEnabled).toBe(false);
  });

  it("uses defaults before anything is saved", async () => {
    const { evaluator } = setup();
    expect(evaluator.cachedSettings()).toEqual(DEFAULT_USAGE_SETTINGS);
    expect((await evaluator.overview()).settings).toEqual(DEFAULT_USAGE_SETTINGS);
  });
});

describe("presets", () => {
  it("every shipped preset names declared Cloudflare sources over the matching window, with a source and a date", () => {
    const registry = new MetricRegistry();
    declareCloudflareUsage(registry);
    expect(CLOUDFLARE_USAGE_PRESETS.length).toBeGreaterThan(0);
    for (const preset of CLOUDFLARE_USAGE_PRESETS) {
      expect(preset.sourceUrl).toMatch(/^https:\/\/developers\.cloudflare\.com\//);
      expect(preset.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const limits = presetToLimits(preset, registry);
      expect(limits).toHaveLength(preset.limits.length);
      for (const l of limits) {
        expect(l).toMatchObject({ scope: "site", provider: preset.provider, enabled: true });
        expect(l.softLimit).toBeLessThanOrEqual(l.hardLimit ?? 0);
      }
    }
  });

  it("turns percent into a whole soft limit and refuses mismatched windows, unknown sources and bad percents", () => {
    const registry = makeRegistry();
    const preset = { id: "p", name: "P", provider: "db-a", checkedOn: "2026-01-01", sourceUrl: "https://example.test", softPercent: 80,
      limits: [{ metric: "db.rows_written", window: "day" as const, hardLimit: 101 }] };
    expect(presetToLimits(preset, registry)).toEqual([limit({ softLimit: 80, hardLimit: 101 })]);
    expect(() => presetToLimits({ ...preset, limits: [{ metric: "db.rows_written", window: "month", hardLimit: 1 }] }, registry)).toThrow("window");
    expect(() => presetToLimits({ ...preset, limits: [{ metric: "db.rows_read", window: "day", hardLimit: 1 }] }, registry)).toThrow("not declared");
    for (const softPercent of [0, -1, 101, Number.NaN]) expect(() => presetToLimits({ ...preset, softPercent }, registry)).toThrow(RangeError);
    expect(findUsagePreset(CLOUDFLARE_USAGE_PRESETS, "nope")).toBeUndefined();
    expect(findUsagePreset(CLOUDFLARE_USAGE_PRESETS, "cloudflare-d1-free")?.provider).toBe("cloudflare-d1");
  });
});

describe("CloudflareD1Database usage counting", () => {
  function fakeD1(meta: Record<string, number | undefined>): D1Database {
    const stmt = {
      bind: () => stmt,
      all: () => Promise.resolve({ results: [], meta }),
      run: () => Promise.resolve({ meta }),
    };
    return { prepare: () => stmt, batch: (list: unknown[]) => Promise.resolve(list.map(() => ({ meta }))) } as unknown as D1Database;
  }

  it("counts billed rows read and written for query, execute and every statement of a batch", async () => {
    const registry = new MetricRegistry();
    declareCloudflareUsage(registry);
    const store = new MemoryUsageStore();
    const recorder = new BatchedUsageRecorder({ registry, store, flushIntervalMs: () => 0, nowFn: () => T0 });
    const db = new CloudflareD1Database(fakeD1({ rows_read: 10, rows_written: 2, changes: 1 }), { usage: { recorder, provider: "cloudflare-d1" } });
    await db.query("SELECT 1");
    await db.execute("UPDATE t SET a = 1");
    await db.batch([{ sql: "a", params: [] }, { sql: "b", params: [] }]);
    await recorder.flush();
    const used = Object.fromEntries((await store.readCurrentUsage(T0)).map((r) => [r.metric, r.used]));
    expect(used).toEqual({ "db.rows_read": 40, "db.rows_written": 8 });
  });

  it("does nothing without a usage option and ignores missing or invalid meta numbers", async () => {
    const plain = new CloudflareD1Database(fakeD1({ rows_read: 10, rows_written: 2 }));
    await expect(plain.query("SELECT 1")).resolves.toBeDefined();
    const registry = new MetricRegistry();
    declareCloudflareUsage(registry);
    const recorder = new BatchedUsageRecorder({ registry, store: new MemoryUsageStore(), flushIntervalMs: () => 0, nowFn: () => T0 });
    const db = new CloudflareD1Database(fakeD1({ rows_read: Number.NaN, rows_written: -3 }), { usage: { recorder, provider: "cloudflare-d1" } });
    await db.execute("UPDATE t SET a = 1");
    expect(recorder.pendingAmount("db.rows_read", "cloudflare-d1")).toBe(0);
    expect(recorder.pendingAmount("db.rows_written", "cloudflare-d1")).toBe(0);
  });
});
