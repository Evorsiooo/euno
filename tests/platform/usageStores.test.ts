import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LocalDatabase } from "../../platform/adapters/local";
import { BatchedUsageRecorder, CachedUsageEvaluator, DEFAULT_USAGE_SETTINGS, MemoryUsageSettingsStore, MemoryUsageStore, SqlUsageSettingsStore } from "../../platform/adapters/usage";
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

  it("counts a batch that is being written, and drops cached counters once the UTC day changes", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let now = T0;
    const inner = new MemoryUsageStore();
    const registry = makeRegistry();
    const settingsStore = new MemoryUsageSettingsStore();
    await settingsStore.saveChange({ settings: settings({ cacheSeconds: 86_400 }) });
    const slow: UsageStore = { addUsage: async (i, a) => { await gate; await inner.addUsage(i, a); }, readCurrentUsage: (a) => inner.readCurrentUsage(a) };
    const recorder = new BatchedUsageRecorder({ registry, store: slow, flushIntervalMs: () => 0, nowFn: () => now });
    const evaluator = new CachedUsageEvaluator({ registry, store: slow, settingsStore, recorder, nowFn: () => now });
    expect((await evaluator.check(key)).used).toBe(0);
    recorder.recordUsage("db.rows_written", "db-a", 40);
    const flushing = recorder.flush();
    expect((await evaluator.check(key)).used).toBe(40);
    release();
    await flushing;
    expect((await evaluator.check(key)).used).toBe(40);
    now += 86_400_000;
    expect((await evaluator.check(key)).used).toBe(0);
  });

  it("does not let a load that started before invalidate() bring old settings back", async () => {
    const store = new MemoryUsageStore();
    const inner = new MemoryUsageSettingsStore();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let first = true;
    const settingsStore: UsageSettingsStore = {
      loadSettings: async () => { const old = await inner.loadSettings(); if (first) { first = false; await gate; } return old; },
      listLimits: () => inner.listLimits(), loadPlanRecords: () => inner.loadPlanRecords(),
      saveChange: (c) => inner.saveChange(c),
    };
    const evaluator = new CachedUsageEvaluator({ registry: makeRegistry(), store, settingsStore, nowFn: () => T0 });
    const stale = evaluator.check(key);
    await inner.saveChange({ upsertLimits: [limit({ hardLimit: 7, softLimit: 3 })] });
    evaluator.invalidate();
    release();
    await stale;
    expect((await evaluator.check(key)).hardLimit).toBe(7);
  });

  it("does not let a caller join a load that started before invalidate()", async () => {
    const inner = new MemoryUsageSettingsStore();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let first = true;
    const settingsStore: UsageSettingsStore = {
      loadSettings: async () => { const old = await inner.loadSettings(); if (first) { first = false; await gate; } return old; },
      listLimits: () => inner.listLimits(), loadPlanRecords: () => inner.loadPlanRecords(),
      saveChange: (c) => inner.saveChange(c),
    };
    const evaluator = new CachedUsageEvaluator({ registry: makeRegistry(), store: new MemoryUsageStore(), settingsStore, nowFn: () => T0 });
    const a = evaluator.check(key);
    await inner.saveChange({ upsertLimits: [limit({ hardLimit: 7, softLimit: 3 })] });
    evaluator.invalidate();
    const b = evaluator.check(key);
    release();
    expect((await b).hardLimit).toBe(7);
    expect((await a).hardLimit).toBe(7);
    expect((await evaluator.check(key)).hardLimit).toBe(7);
  });

  it("backs off a failing store even with no snapshot, and refuses a snapshot from an earlier UTC day", async () => {
    let reads = 0;
    let now = T0;
    const store = new MemoryUsageStore();
    let broken = true;
    const evaluator = new CachedUsageEvaluator({
      registry: makeRegistry(),
      store: { addUsage: (i, a) => store.addUsage(i, a), readCurrentUsage: (a) => { reads += 1; return broken ? Promise.reject(new Error("down")) : store.readCurrentUsage(a); } },
      settingsStore: new MemoryUsageSettingsStore(),
      nowFn: () => now,
    });
    for (let i = 0; i < 4; i += 1) await expect(evaluator.check(key)).rejects.toThrow("down");
    expect(reads).toBe(1);
    broken = false;
    now += 31_000;
    await evaluator.check(key);
    expect(reads).toBe(2);
    broken = true;
    now += 86_400_000;
    await expect(evaluator.check(key)).rejects.toThrow("down");
  });

  it("keeps the admin's timings after invalidate(), and retries a failing store after the default wait when there is no snapshot", async () => {
    let now = T0;
    let broken = false;
    let reads = 0;
    const store = new MemoryUsageStore();
    const settingsStore = new MemoryUsageSettingsStore();
    await settingsStore.saveChange({ settings: settings({ cacheSeconds: 3_600, flushIntervalSeconds: 77 }) });
    const evaluator = new CachedUsageEvaluator({
      registry: makeRegistry(),
      store: { addUsage: (i, a) => store.addUsage(i, a), readCurrentUsage: (a) => { reads += 1; return broken ? Promise.reject(new Error("down")) : store.readCurrentUsage(a); } },
      settingsStore,
      nowFn: () => now,
    });
    await evaluator.check(key);
    evaluator.invalidate();
    expect(evaluator.cachedSettings().flushIntervalSeconds).toBe(77);
    broken = true;
    now += 3_601_000;
    await expect(evaluator.check(key)).rejects.toThrow("down");
    expect(reads).toBe(2);
    now += 29_000;
    await expect(evaluator.check(key)).rejects.toThrow("down");
    expect(reads).toBe(2);
    now += 2_000;
    await expect(evaluator.check(key)).rejects.toThrow("down");
    expect(reads).toBe(3);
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

