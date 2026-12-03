import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CLOUDFLARE_USAGE_SOURCES } from "../../platform/adapters/cloudflare/usageSources";
import { BatchedUsageRecorder, MemoryUsageStore, evaluateUsage, usageWindowKey } from "../../platform/adapters/usage";
import type { UsageIncrement, UsageStore } from "../../platform/contracts";
import { T0, limit, makeRegistry, settings, source } from "./usageHelpers";

describe("usageWindowKey", () => {
  it("formats UTC day and month keys and rejects non-finite times", () => {
    expect(usageWindowKey("day", Date.UTC(2026, 0, 31, 23, 59, 59))).toBe("2026-01-31");
    expect(usageWindowKey("month", Date.UTC(2026, 0, 31, 23, 59, 59))).toBe("2026-01");
    expect(usageWindowKey("day", Date.UTC(2026, 1, 1))).toBe("2026-02-01");
    expect(() => usageWindowKey("day", Number.NaN)).toThrow(RangeError);
  });
});

describe("MetricRegistry", () => {
  it("declares sources, finds them by provider and metric, and rejects bad or repeated declarations", () => {
    const registry = makeRegistry();
    expect(registry.get({ metric: "voice.minutes", provider: "voice-a" })?.window).toBe("month");
    expect(registry.get({ metric: "voice.minutes", provider: "voice-b" })).toBeUndefined();
    expect(registry.list()).toHaveLength(2);
    expect(() => registry.require({ metric: "x.y", provider: "db-a" })).toThrow("not declared");
    expect(() => registry.declare(source("db.rows_written", "db-a"))).toThrow("already declared");
    // Same metric under another provider is a different source (and may use another window).
    expect(() => registry.declare(source("db.rows_written", "db-b", "month"))).not.toThrow();
    for (const badMetric of ["rows", "DB.rows", "db.", ".rows", "db rows.x", "1db.rows"]) {
      expect(() => registry.declare(source(badMetric, "p"))).toThrow(RangeError);
    }
    for (const badProvider of ["", "Provider", "a b", "-x"]) {
      expect(() => registry.declare(source("db.rows", badProvider))).toThrow(RangeError);
    }
    expect(() => registry.declare({ ...source("db.rows", "p"), window: "week" as "day" })).toThrow(RangeError);
  });

  it("holds no vendor product names in the generic metric ids it ships with Cloudflare sources", () => {
    for (const s of CLOUDFLARE_USAGE_SOURCES) {
      expect(s.metric).not.toMatch(/d1|r2|do_|sfu|cloudflare/i);
    }
  });
});

describe("evaluateUsage", () => {
  const base = { metric: "db.rows_written", provider: "db-a", settings: settings(), limit: limit(), used: 0, amount: 0, optional: false };

  it("moves ok, soft, hard at the limits, counting the amount about to be used", () => {
    expect(evaluateUsage({ ...base, used: 79 })).toMatchObject({ state: "ok", allowed: true, shedOptional: false, enforced: true });
    expect(evaluateUsage({ ...base, used: 80 })).toMatchObject({ state: "soft", allowed: true, shedOptional: true });
    expect(evaluateUsage({ ...base, used: 79, amount: 1 })).toMatchObject({ state: "soft" });
    expect(evaluateUsage({ ...base, used: 99 })).toMatchObject({ state: "soft", allowed: true });
    expect(evaluateUsage({ ...base, used: 99, amount: 1 })).toMatchObject({ state: "hard", allowed: false });
    expect(evaluateUsage({ ...base, used: 100 })).toMatchObject({ state: "hard", allowed: false, shedOptional: true });
  });

  it("refuses optional actions while shedding but lets essential ones through below the hard limit", () => {
    const soft = { ...base, used: 90 };
    expect(evaluateUsage({ ...soft, optional: true })).toMatchObject({ allowed: false, shedOptional: true });
    expect(evaluateUsage({ ...soft, optional: false })).toMatchObject({ allowed: true, shedOptional: true });
  });

  it("treats a hard limit of 0 as already reached and a null limit as no limit", () => {
    expect(evaluateUsage({ ...base, limit: limit({ softLimit: null, hardLimit: 0 }) })).toMatchObject({ state: "hard", allowed: false });
    expect(evaluateUsage({ ...base, used: 1e12, limit: limit({ softLimit: null, hardLimit: null }) })).toMatchObject({ state: "ok", allowed: true, enforced: true });
    expect(evaluateUsage({ ...base, used: 1e12, limit: undefined })).toMatchObject({ state: "ok", allowed: true, enforced: false, softLimit: null, hardLimit: null });
  });

  it("enforces nothing when the master switch or the limit's own switch is off, but still reports the state", () => {
    const over = { ...base, used: 500, optional: true };
    expect(evaluateUsage({ ...over, settings: settings({ limitsEnabled: false }) })).toMatchObject({ state: "hard", allowed: true, shedOptional: false, enforced: false });
    expect(evaluateUsage({ ...over, limit: limit({ enabled: false }) })).toMatchObject({ state: "hard", allowed: true, shedOptional: false, enforced: false });
  });

  it("with protection off, soft limits stop shedding but the hard limit still refuses", () => {
    const noProtection = settings({ protectionEnabled: false });
    expect(evaluateUsage({ ...base, settings: noProtection, used: 90, optional: true })).toMatchObject({ state: "soft", allowed: true, shedOptional: false });
    expect(evaluateUsage({ ...base, settings: noProtection, used: 100 })).toMatchObject({ state: "hard", allowed: false, shedOptional: false });
  });

  it("satisfies ordering invariants for any limits and usage", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000 }), fc.integer({ min: 0, max: 1_000 }), fc.integer({ min: 0, max: 2_000 }),
        fc.integer({ min: 0, max: 50 }), fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(),
        (a, b, used, amount, optional, limitsEnabled, protectionEnabled, limitEnabled) => {
          const [soft, hard] = a <= b ? [a, b] : [b, a];
          const d = evaluateUsage({
            ...base, used, amount, optional,
            settings: settings({ limitsEnabled, protectionEnabled }),
            limit: limit({ softLimit: soft, hardLimit: hard, enabled: limitEnabled }),
          });
          const projected = used + amount;
          expect(d.state).toBe(projected >= hard ? "hard" : projected >= soft ? "soft" : "ok");
          const enforced = limitsEnabled && limitEnabled;
          expect(d.enforced).toBe(enforced);
          expect(d.allowed).toBe(!(enforced && d.state === "hard") && !(optional && d.shedOptional));
          expect(d.shedOptional).toBe(enforced && protectionEnabled && d.state !== "ok");
          if (!enforced) expect(d.allowed).toBe(true);
        },
      ),
    );
  });
});

function storeCases(): readonly { name: string; make: () => UsageStore }[] {
  return [{ name: "MemoryUsageStore", make: () => new MemoryUsageStore() }];
}

describe.each(storeCases())("$name", ({ make }) => {
  it("sums increments per provider in the current window and drops expired windows", async () => {
    const store = make();
    const inc = (amount: number, provider = "db-a"): UsageIncrement => ({ metric: "db.rows_written", provider, window: "day", amount });
    await store.addUsage([inc(5), inc(7), inc(1, "db-b")], T0);
    await store.addUsage([{ metric: "voice.minutes", provider: "voice-a", window: "month", amount: 3 }], T0);
    const read = (await store.readCurrentUsage(T0 + 3_600_000)).map((r) => `${r.provider}/${r.metric}=${r.used}`).sort();
    expect(read).toEqual(["db-a/db.rows_written=12", "db-b/db.rows_written=1", "voice-a/voice.minutes=3"]);
    const nextDay = (await store.readCurrentUsage(T0 + 86_400_000)).map((r) => r.metric);
    expect(nextDay).toEqual(["voice.minutes"]);
  });

  it("rejects bad increments without writing any of the batch", async () => {
    const store = make();
    await expect(
      store.addUsage([{ metric: "a.b", provider: "p", window: "day", amount: 1 }, { metric: "a.b", provider: "p", window: "day", amount: -1 }], T0),
    ).rejects.toThrow(RangeError);
    expect(await store.readCurrentUsage(T0)).toEqual([]);
    await expect(store.addUsage([{ metric: "a.b", provider: "p", window: "year" as "day", amount: 1 }], T0)).rejects.toThrow(RangeError);
  });
});

describe("BatchedUsageRecorder", () => {
  function setup(intervalMs = 10_000) {
    let now = T0;
    const store = new MemoryUsageStore();
    const calls: (readonly UsageIncrement[])[] = [];
    const wrapped: UsageStore = {
      addUsage: (inc, at) => { calls.push(inc); return store.addUsage(inc, at); },
      readCurrentUsage: (at) => store.readCurrentUsage(at),
    };
    const recorder = new BatchedUsageRecorder({ registry: makeRegistry(), store: wrapped, flushIntervalMs: () => intervalMs, nowFn: () => now });
    return { recorder, store, calls, advance: (ms: number) => { now += ms; }, wrapped };
  }

  it("keeps counts in memory, then writes one combined increment per source", async () => {
    const { recorder, store, calls } = setup();
    recorder.recordUsage("db.rows_written", "db-a", 3);
    recorder.recordUsage("db.rows_written", "db-a", 4.9);
    recorder.recordUsage("voice.minutes", "voice-a", 2);
    expect(recorder.pendingAmount("db.rows_written", "db-a")).toBe(7);
    expect(recorder.pendingAmount("db.rows_written", "other")).toBe(0);
    expect(await store.readCurrentUsage(T0)).toEqual([]);
    expect(await recorder.flush()).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(2);
    expect(recorder.pendingAmount("db.rows_written", "db-a")).toBe(0);
    expect((await store.readCurrentUsage(T0)).find((r) => r.metric === "db.rows_written")?.used).toBe(7);
  });

  it("flushIfDue writes at most once per interval and reports whether anything is still pending", async () => {
    const { recorder, calls, advance } = setup(10_000);
    recorder.recordUsage("db.rows_written", "db-a", 1);
    expect(await recorder.flushIfDue()).toBe(true);
    recorder.recordUsage("db.rows_written", "db-a", 1);
    advance(9_999);
    expect(await recorder.flushIfDue()).toBe(false);
    expect(calls).toHaveLength(1);
    advance(1);
    expect(await recorder.flushIfDue()).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("rejects unknown sources and bad amounts at the call site, and ignores zero", () => {
    const { recorder } = setup();
    expect(() => recorder.recordUsage("db.rows_read", "db-a", 1)).toThrow("not declared");
    expect(() => recorder.recordUsage("db.rows_written", "db-a", -1)).toThrow(RangeError);
    expect(() => recorder.recordUsage("db.rows_written", "db-a", Number.POSITIVE_INFINITY)).toThrow(RangeError);
    recorder.recordUsage("db.rows_written", "db-a", 0.4);
    expect(recorder.pendingAmount("db.rows_written", "db-a")).toBe(0);
  });

  it("keeps counts when the store fails and writes them on the next flush, with counts added meanwhile", async () => {
    const { recorder, store, wrapped } = setup();
    let failing = true;
    const flaky = new BatchedUsageRecorder({
      registry: makeRegistry(),
      store: { addUsage: (inc, at) => (failing ? Promise.reject(new Error("down")) : wrapped.addUsage(inc, at)), readCurrentUsage: (at) => wrapped.readCurrentUsage(at) },
      flushIntervalMs: () => 0,
      nowFn: () => T0,
    });
    flaky.recordUsage("db.rows_written", "db-a", 5);
    expect(await flaky.flush()).toBe(false);
    expect(flaky.pendingAmount("db.rows_written", "db-a")).toBe(5);
    flaky.recordUsage("db.rows_written", "db-a", 2);
    failing = false;
    expect(await flaky.flush()).toBe(true);
    expect((await store.readCurrentUsage(T0))[0]?.used).toBe(7);
    expect(recorder.pendingAmount("db.rows_written", "db-a")).toBe(0);
  });

  it("shares one write between overlapping flushes and loses no count recorded during it", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const inner = new MemoryUsageStore();
    let writes = 0;
    const recorder = new BatchedUsageRecorder({
      registry: makeRegistry(),
      store: { addUsage: async (inc, at) => { writes += 1; await gate; await inner.addUsage(inc, at); }, readCurrentUsage: (at) => inner.readCurrentUsage(at) },
      flushIntervalMs: () => 0,
      nowFn: () => T0,
    });
    recorder.recordUsage("db.rows_written", "db-a", 1);
    const first = recorder.flush();
    const second = recorder.flush();
    recorder.recordUsage("db.rows_written", "db-a", 10);
    release();
    await Promise.all([first, second]);
    expect(writes).toBe(1);
    expect(recorder.pendingAmount("db.rows_written", "db-a")).toBe(10);
    await recorder.flush();
    expect((await inner.readCurrentUsage(T0))[0]?.used).toBe(11);
  });
});

