import { describe, expect, it } from "vitest";
import { MultiBucketObjectStorage } from "../../platform/adapters/cloudflare/MultiBucketObjectStorage";
import { CachedUsageEvaluator, MemoryUsageSettingsStore, MemoryUsageStore, MetricRegistry } from "../../platform/adapters/usage";
import { createTargetUsedBytes } from "../../platform/adapters/storage";
import type { UsageLimit } from "../../platform/contracts";
import { countStorageBytes, storageLimitGate } from "../../worker/storageUsage";
import { makeServices } from "./support/services";

/** `storage.bytes`: a current total per storage, read from the app's own database. */
const limit = (over: Partial<UsageLimit>): UsageLimit => ({ scope: "site", provider: "a", metric: "storage.bytes", softLimit: null, hardLimit: null, enabled: true, ...over });

async function setup(limits: readonly UsageLimit[] = []) {
  const db = makeServices().usage.database;
  const settingsStore = new MemoryUsageSettingsStore();
  await settingsStore.saveChange({ upsertLimits: limits });
  const evaluator = new CachedUsageEvaluator({ registry: new MetricRegistry(), store: new MemoryUsageStore(), settingsStore });
  const usage = { evaluator, database: db };
  const s3 = { endpointUrl: "https://s3.example.test", region: "auto", bucketName: "b", accessKeyId: "k", secretAccessKey: "s" };
  const target = (targetId: string, priority: number) => ({ config: { targetId, provider: "s3" as const, publicBaseUrl: "https://cdn.test", softCapBytes: 1_000, priority, enabled: true }, s3 });
  const storage = new MultiBucketObjectStorage({ targets: [target("a", 1), target("b", 2)], getTargetUsedBytes: createTargetUsedBytes(db), mayTake: storageLimitGate(usage) });
  countStorageBytes(usage, storage);
  const hold = (id: string, targetId: string, bytes: number) =>
    db.execute("INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, 'audio/mpeg', 1, 1)", [id, targetId, id, id, bytes]);
  const rows = async () => (await evaluator.overview()).rows.map((row) => [row.source.provider, row.source.window, row.decision.used, row.decision.state]);
  return { db, evaluator, storage, hold, rows };
}

describe("stored bytes as a usage total", () => {
  it("is what each storage holds now: it falls when files go, however the answer was cached before", async () => {
    const t = await setup();
    expect(await t.rows()).toEqual([["a", "current", 0, "ok"], ["b", "current", 0, "ok"]]);
    await t.hold("1", "a", 300);
    await t.hold("2", "b", 50);
    expect(await t.rows()).toEqual([["a", "current", 300, "ok"], ["b", "current", 50, "ok"]]);
    await t.db.execute("DELETE FROM stored_objects WHERE id = '1'");
    expect((await t.evaluator.check({ metric: "storage.bytes", provider: "a" })).used).toBe(0);
  });

  it("sends new files elsewhere once a storage would reach its limit, and refuses when none may take them", async () => {
    const t = await setup([limit({ hardLimit: 500 })]);
    await t.hold("1", "a", 400);
    expect((await t.storage.selectWritableTarget(99)).targetId).toBe("a");
    expect((await t.storage.selectWritableTarget(100)).targetId).toBe("b");
    await t.hold("2", "b", 900);
    await expect(t.storage.selectWritableTarget(200)).rejects.toThrow(/capacity/);
    expect((await t.rows())[0]).toEqual(["a", "current", 400, "ok"]);
  });

  it("stops uploads at the soft limit too, and nothing when the limit is off", async () => {
    const soft = await setup([limit({ softLimit: 100 })]);
    await soft.hold("1", "a", 100);
    expect((await soft.storage.selectWritableTarget(1)).targetId).toBe("b");
    const off = await setup([limit({ hardLimit: 1, enabled: false })]);
    expect((await off.storage.selectWritableTarget(10)).targetId).toBe("a");
  });

  it("refuses nothing when the limits cannot be read", async () => {
    const gate = storageLimitGate({ evaluator: { check: () => Promise.reject(new Error("down")) } as unknown as CachedUsageEvaluator });
    expect(await gate("a", 1)).toBe(true);
  });

  it("is not something that can be counted up, and other unknown sources are still a mistake", async () => {
    const t = await setup();
    await expect(t.evaluator.check({ metric: "db.nothing", provider: "a" })).rejects.toThrow(/not declared/);
  });
});
