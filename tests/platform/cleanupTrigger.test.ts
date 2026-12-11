import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  CleanupTrigger,
  type CleanupSettings,
  type CleanupSweepResult,
  DEFAULT_CLEANUP_SETTINGS,
  ExpiredDataSweeper,
  SqlCleanupSettingsStore,
  createSweepRunner,
  validateCleanupSettings,
} from "../../platform/adapters/cleanup";
import { LocalDatabase } from "../../platform/adapters/local/LocalDatabase";
import { LocalObjectStorage } from "../../platform/adapters/local/LocalObjectStorage";
import type { StorageTargetConfig } from "../../platform/contracts";

const TARGET: StorageTargetConfig = { targetId: "t1", provider: "r2", publicBaseUrl: "https://cdn.example.com/", softCapBytes: 100, priority: 1, enabled: true };
const T0 = 1_700_000_000_000;

function openDb(): LocalDatabase {
  const db = new LocalDatabase();
  const dir = path.resolve("drizzle/migrations");
  for (const file of ["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0002_tidy_goblin_queen.sql", "0004_sql_coordinator_tables.sql"]) {
    db.execRaw(fs.readFileSync(path.join(dir, file), "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  return db;
}

async function addExpired(db: LocalDatabase, id: string, expiresAt: number): Promise<void> {
  await db.execute(
    "INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [id, "t1", `k/${id}`, 1, "audio/ogg", "u", expiresAt, expiresAt - 1_000],
  );
}

const pendingCount = async (db: LocalDatabase) =>
  Number((await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM pending_uploads")).rows[0]?.n);

function build(opts: { nowRef: { now: number }; sweep?: (nowUtcMs: number, settings: CleanupSettings) => Promise<CleanupSweepResult>; db?: LocalDatabase; log?: (d: string) => void }) {
  const db = opts.db ?? openDb();
  const settings = new SqlCleanupSettingsStore(db, () => opts.nowRef.now);
  const sweep = vi.fn(opts.sweep ?? (async () => ({ expiredUploadsSwept: 0, staleLeasesCleared: 0, expiredRateLimitsCleared: 0 })));
  const trigger = new CleanupTrigger({ db, settings, sweep, log: opts.log ?? (() => undefined), nowFn: () => opts.nowRef.now });
  return { db, settings, sweep, trigger };
}

describe("CleanupTrigger", () => {
  it("sweeps on the first call, then waits for the admin interval", async () => {
    const nowRef = { now: T0 };
    const { trigger, sweep } = build({ nowRef });
    await trigger.poke();
    expect(sweep).toHaveBeenCalledTimes(1);
    expect(sweep).toHaveBeenCalledWith(T0, DEFAULT_CLEANUP_SETTINGS);
    nowRef.now = T0 + DEFAULT_CLEANUP_SETTINGS.intervalSeconds * 1_000 - 1;
    await trigger.poke();
    expect(sweep).toHaveBeenCalledTimes(1);
    // A sweep can start up to one refresh period (60 s) after the interval ends.
    nowRef.now = T0 + DEFAULT_CLEANUP_SETTINGS.intervalSeconds * 1_000 + 60_000;
    await trigger.poke();
    expect(sweep).toHaveBeenCalledTimes(2);
  });

  it("starts one sweep per interval across separate instances sharing a database", async () => {
    const nowRef = { now: T0 };
    const db = openDb();
    const sweep = vi.fn(async (): Promise<CleanupSweepResult> => ({ expiredUploadsSwept: 0, staleLeasesCleared: 0, expiredRateLimitsCleared: 0 }));
    const triggers = Array.from({ length: 5 }, () => build({ nowRef, db, sweep }).trigger);
    await Promise.all(triggers.map((t) => t.poke()));
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it("does not repeat the same call while one is still running", async () => {
    const nowRef = { now: T0 };
    let release: () => void = () => undefined;
    const sweep = vi.fn(() => new Promise<CleanupSweepResult>((resolve) => {
      release = () => resolve({ expiredUploadsSwept: 0, staleLeasesCleared: 0, expiredRateLimitsCleared: 0 });
    }));
    const { trigger } = build({ nowRef, sweep });
    const first = trigger.poke();
    await vi.waitFor(() => expect(sweep).toHaveBeenCalledTimes(1));
    await trigger.poke();
    release();
    await first;
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it("never sweeps while the admin switch is off, and starts again after it is switched on", async () => {
    const nowRef = { now: T0 };
    const { trigger, sweep, settings } = build({ nowRef });
    await settings.save({ ...DEFAULT_CLEANUP_SETTINGS, enabled: false });
    await trigger.poke();
    nowRef.now += 3_600_000;
    await trigger.poke();
    expect(sweep).not.toHaveBeenCalled();
    await settings.save({ ...DEFAULT_CLEANUP_SETTINGS, enabled: true });
    trigger.invalidate();
    await trigger.poke();
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it("uses the admin interval, not a built-in one", async () => {
    const nowRef = { now: T0 };
    const { trigger, sweep, settings } = build({ nowRef });
    await settings.save({ ...DEFAULT_CLEANUP_SETTINGS, intervalSeconds: 30 });
    await trigger.poke();
    nowRef.now = T0 + 29_999;
    trigger.invalidate();
    await trigger.poke();
    expect(sweep).toHaveBeenCalledTimes(1);
    nowRef.now = T0 + 30_000;
    trigger.invalidate();
    await trigger.poke();
    expect(sweep).toHaveBeenCalledTimes(2);
  });

  it("looks at the database at most once per minute per instance", async () => {
    const nowRef = { now: T0 };
    const { trigger, db } = build({ nowRef });
    const query = vi.spyOn(db, "query");
    await trigger.poke();
    const callsAfterFirst = query.mock.calls.length;
    for (let i = 0; i < 20; i += 1) {
      nowRef.now += 1_000;
      await trigger.poke();
    }
    expect(query.mock.calls.length).toBe(callsAfterFirst);
  });

  it("logs a failed sweep, does not throw, and retries at the next interval", async () => {
    const nowRef = { now: T0 };
    const log = vi.fn();
    const sweep = vi
      .fn<() => Promise<CleanupSweepResult>>()
      .mockRejectedValueOnce(new Error("storage down"))
      .mockResolvedValue({ expiredUploadsSwept: 0, staleLeasesCleared: 0, expiredRateLimitsCleared: 0 });
    const { trigger } = build({ nowRef, sweep, log });
    await expect(trigger.poke()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("cleanup failed: storage down");
    nowRef.now = T0 + DEFAULT_CLEANUP_SETTINGS.intervalSeconds * 1_000;
    await trigger.poke();
    expect(sweep).toHaveBeenCalledTimes(2);
  });

  it("logs and survives a database failure", async () => {
    const nowRef = { now: T0 };
    const log = vi.fn();
    const { trigger, db } = build({ nowRef, log });
    vi.spyOn(db, "query").mockRejectedValue(new Error("db gone"));
    await expect(trigger.poke()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("cleanup failed: db gone");
  });

  it("removes expired uploads and objects end to end, limited by the admin per-run cap", async () => {
    const nowRef = { now: T0 };
    const db = openDb();
    const storage = new LocalObjectStorage({ targets: [TARGET] });
    for (let i = 0; i < 5; i += 1) {
      await storage.putObject("t1", `k/u${i}`, new Uint8Array([1]));
      await addExpired(db, `u${i}`, T0 - 60_000);
    }
    const { settings } = build({ nowRef, db });
    // The real runner, two chunks of two rows per run.
    await settings.save({ ...DEFAULT_CLEANUP_SETTINGS, batchSize: 2, maxBatchesPerRun: 2, intervalSeconds: 10 });
    const real = new CleanupTrigger({ db, settings, sweep: createSweepRunner(db, storage), log: () => undefined, nowFn: () => nowRef.now });
    await real.poke();
    expect(await pendingCount(db)).toBe(1);
    expect(await storage.head("t1", "k/u0")).toBeNull();
    nowRef.now = T0 + 10_000;
    await real.poke();
    expect(await pendingCount(db)).toBe(0);
    expect(await storage.head("t1", "k/u4")).toBeNull();
  });
});

describe("ExpiredDataSweeper maxBatches", () => {
  it("rejects a cap below one", () => {
    const db = openDb();
    const storage = new LocalObjectStorage({ targets: [TARGET] });
    expect(() => new ExpiredDataSweeper({ db, storage, maxBatches: 0 })).toThrow(RangeError);
  });
});

describe("cleanup settings", () => {
  it("starts with defaults and saves a validated copy", async () => {
    const db = openDb();
    const store = new SqlCleanupSettingsStore(db, () => T0);
    expect(await store.load()).toEqual(DEFAULT_CLEANUP_SETTINGS);
    const changed = { ...DEFAULT_CLEANUP_SETTINGS, intervalSeconds: 120, enabled: false };
    await store.save(changed);
    expect(await store.load()).toEqual(changed);
  });

  it("falls back to defaults for damaged or out-of-range stored values", async () => {
    const db = openDb();
    const store = new SqlCleanupSettingsStore(db, () => T0);
    for (const bad of ["not json", "null", JSON.stringify({ intervalSeconds: 1 }), JSON.stringify({ enabled: "yes" })]) {
      await db.execute(
        "INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES ('cleanup', ?, 1) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        [bad],
      );
      expect(await store.load()).toEqual(DEFAULT_CLEANUP_SETTINGS);
    }
  });

  it("merges missing fields from the defaults", async () => {
    const db = openDb();
    await db.execute("INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES ('cleanup', ?, 1)", [JSON.stringify({ intervalSeconds: 60 })]);
    expect(await new SqlCleanupSettingsStore(db).load()).toEqual({ ...DEFAULT_CLEANUP_SETTINGS, intervalSeconds: 60 });
  });

  it("rejects every out-of-range value on save", async () => {
    const d = DEFAULT_CLEANUP_SETTINGS;
    const bad = [
      { ...d, intervalSeconds: 9 }, { ...d, intervalSeconds: 2_592_001 }, { ...d, intervalSeconds: 1.5 },
      { ...d, batchSize: 0 }, { ...d, batchSize: 1_001 }, { ...d, maxBatchesPerRun: 0 }, { ...d, maxBatchesPerRun: 1_001 },
      { ...d, expiryGraceSeconds: -1 }, { ...d, expiryGraceSeconds: 86_401 }, { ...d, enabled: "true" as unknown as boolean },
    ];
    for (const settings of bad) {
      expect(() => validateCleanupSettings(settings)).toThrow(RangeError);
      await expect(new SqlCleanupSettingsStore(openDb()).save(settings)).rejects.toThrow(RangeError);
    }
    expect(validateCleanupSettings({ ...d, intervalSeconds: 10, batchSize: 1, maxBatchesPerRun: 1, expiryGraceSeconds: 0 })).toBeTruthy();
    expect(validateCleanupSettings({ ...d, intervalSeconds: 2_592_000, batchSize: 1_000, maxBatchesPerRun: 1_000, expiryGraceSeconds: 86_400 })).toBeTruthy();
  });
});

describe("cleanup robustness", () => {
  it("backs off after a database failure instead of retrying on every call", async () => {
    const nowRef = { now: T0 };
    const { trigger, db } = build({ nowRef });
    const query = vi.spyOn(db, "query").mockRejectedValue(new Error("db gone"));
    await trigger.poke();
    for (let i = 0; i < 10; i += 1) {
      nowRef.now += 1_000;
      await trigger.poke();
    }
    expect(query).toHaveBeenCalledTimes(1);
    nowRef.now = T0 + 60_000;
    await trigger.poke();
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("does not reject when the log callback throws", async () => {
    const nowRef = { now: T0 };
    const sweep = vi.fn(async (): Promise<CleanupSweepResult> => { throw new Error("x"); });
    const { trigger } = build({ nowRef, sweep, log: () => { throw new Error("log broke"); } });
    await expect(trigger.poke()).resolves.toBeUndefined();
  });

  it("a stubborn object cannot block healthy rows behind it across sweeps", async () => {
    const db = openDb();
    const storage = new LocalObjectStorage({ targets: [TARGET] });
    // Poison rows point at a target the storage does not know, so their delete always throws.
    for (let i = 0; i < 3; i += 1) {
      await db.execute(
        "INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES (?, 'unknown', ?, 1, 'audio/ogg', 'u', ?, 1)",
        [`bad${i}`, `k/bad${i}`, T0 - 100_000 + i],
      );
    }
    await storage.putObject("t1", "k/good", new Uint8Array([1]));
    await addExpired(db, "good", T0 - 50_000);
    const run = (now: number) =>
      new ExpiredDataSweeper({ db, storage, batchSize: 2, maxBatches: 1, expiryGraceMs: 0, retryDelayMs: 3_600_000 }).runSweep(now).catch(() => null);
    await run(T0);
    await run(T0 + 1_000);
    expect(await storage.head("t1", "k/good")).toBeNull();
    expect(await pendingCount(db)).toBe(3);
  });
});
