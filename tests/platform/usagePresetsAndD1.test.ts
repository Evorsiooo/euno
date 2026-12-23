import { describe, expect, it } from "vitest";
import { CloudflareD1Database } from "../../platform/adapters/cloudflare/D1Database";
import { CLOUDFLARE_USAGE_PRESETS } from "../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareUsage } from "../../platform/adapters/cloudflare/usageSources";
import { BatchedUsageRecorder, MemoryUsageStore, MetricRegistry, findUsagePreset, presetToLimits } from "../../platform/adapters/usage";
import { T0, limit, makeRegistry } from "./usageHelpers";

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

describe("voice presets", () => {
  it("ship dated, sourced seed limits for Cloudflare voice, Daily and LiveKit minutes, and none for people at once", async () => {
    const { DAILY_USAGE_PRESETS, declareDailyUsage } = await import("../../platform/adapters/daily");
    const { LIVEKIT_USAGE_PRESETS, LIVEKIT_USAGE_SOURCES, declareLiveKitUsage } = await import("../../platform/adapters/livekit");
    const registry = new MetricRegistry();
    declareCloudflareUsage(registry);
    declareDailyUsage(registry);
    declareLiveKitUsage(registry);
    const all = [...CLOUDFLARE_USAGE_PRESETS, ...DAILY_USAGE_PRESETS, ...LIVEKIT_USAGE_PRESETS];
    const voice = all.filter((p) => p.limits.some((l) => l.metric === "voice.minutes"));
    expect(voice.map((p) => [p.provider, p.limits[0]?.hardLimit, p.softPercent, p.limits[0]?.window])).toEqual([
      ["cloudflare", 10_000, 80, "month"],
      ["daily", 10_000, 80, "month"],
      ["livekit", 5_000, 80, "month"],
    ]);
    for (const preset of voice) {
      expect(preset.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(preset.sourceUrl).toMatch(/^https:\/\//);
      const limits = presetToLimits(preset, registry);
      expect(limits[0]).toMatchObject({ metric: "voice.minutes", softLimit: (preset.limits[0]?.hardLimit ?? 0) * 0.8 });
    }
    expect(all.some((p) => p.limits.some((l) => ["voice.peak_participants", "voice.egress_bytes", "storage.bytes"].includes(l.metric)))).toBe(false);
    expect(LIVEKIT_USAGE_SOURCES.map((s) => [s.metric, s.window])).toEqual([["voice.minutes", "month"], ["voice.egress_bytes", "month"], ["voice.peak_participants", "day"]]);
  });
});
