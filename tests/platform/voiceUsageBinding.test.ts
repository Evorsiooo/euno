import { describe, expect, it } from "vitest";
import { createVoiceBudgetView, createVoiceUsageSink, VoiceRouter } from "../../platform/adapters/voice";
import { MemoryUsageSettingsStore, MemoryUsageStore, CachedUsageEvaluator, BatchedUsageRecorder } from "../../platform/adapters/usage";
import type { JoinDescriptor, VoiceTransport } from "../../platform/contracts";
import { T0, limit, makeRegistry, settings } from "./usageHelpers";

const transport = (providerId: string): Pick<VoiceTransport, "providerId" | "capabilities"> => ({
  providerId,
  capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes" },
});

async function setup(options: { used: number; soft?: number | null; hard?: number | null; enabled?: boolean; limitsEnabled?: boolean; protectionEnabled?: boolean; noLimit?: boolean }) {
  const registry = makeRegistry();
  const store = new MemoryUsageStore();
  await store.addUsage([{ metric: "voice.minutes", provider: "voice-a", window: "month", amount: options.used }], T0);
  const settingsStore = new MemoryUsageSettingsStore();
  await settingsStore.saveChange({
    settings: settings({ limitsEnabled: options.limitsEnabled ?? true, protectionEnabled: options.protectionEnabled ?? true }),
    upsertLimits: options.noLimit ? [] : [limit({ provider: "voice-a", metric: "voice.minutes", softLimit: options.soft ?? 80, hardLimit: options.hard ?? 100, enabled: options.enabled ?? true })],
  });
  const evaluator = new CachedUsageEvaluator({ registry, store, settingsStore, nowFn: () => T0 });
  return createVoiceBudgetView(evaluator, [transport("voice-a")]);
}

describe("voice budget view over the limits evaluator", () => {
  it("is ok below the soft limit", async () => {
    expect(await (await setup({ used: 10 })).state("voice-a")).toBe("ok");
  });

  it("asks for a switch at the soft limit and never answers prepare", async () => {
    expect(await (await setup({ used: 80 })).state("voice-a")).toBe("switch");
  });

  it("is exhausted at the hard limit", async () => {
    expect(await (await setup({ used: 100 })).state("voice-a")).toBe("exhausted");
  });

  it("does not switch at the soft limit when automatic protection is off, but still stops at the hard limit", async () => {
    expect(await (await setup({ used: 90, protectionEnabled: false })).state("voice-a")).toBe("ok");
    expect(await (await setup({ used: 100, protectionEnabled: false })).state("voice-a")).toBe("exhausted");
  });

  it("is ok when limits are off, the limit is off, or no limit is set", async () => {
    expect(await (await setup({ used: 500, limitsEnabled: false })).state("voice-a")).toBe("ok");
    expect(await (await setup({ used: 500, enabled: false })).state("voice-a")).toBe("ok");
    expect(await (await setup({ used: 500, noLimit: true })).state("voice-a")).toBe("ok");
  });

  it("treats a provider it has no transport for as exhausted so it is never picked", async () => {
    expect(await (await setup({ used: 0 })).state("other")).toBe("exhausted");
  });
});

describe("voice usage sink", () => {
  it("counts voice minutes under the provider's own id", async () => {
    const registry = makeRegistry();
    const store = new MemoryUsageStore();
    const recorder = new BatchedUsageRecorder({ registry, store, flushIntervalMs: () => 0, nowFn: () => T0 });
    const sink = createVoiceUsageSink(recorder);
    await sink.record({ providerId: "voice-a", metric: "voice.minutes", amount: 7, atUtcMs: T0 });
    expect(recorder.pendingAmount("voice.minutes", "voice-a")).toBe(7);
  });

  it("rounds a fractional report up so a short one is never lost", () => {
    const recorder = new BatchedUsageRecorder({ registry: makeRegistry(), store: new MemoryUsageStore(), flushIntervalMs: () => 0 });
    void createVoiceUsageSink(recorder).record({ providerId: "voice-a", metric: "voice.minutes", amount: 0.2, atUtcMs: T0 });
    expect(recorder.pendingAmount("voice.minutes", "voice-a")).toBe(1);
  });

  it("rejects a metric no adapter declared, so a mis-wired provider is noticed", async () => {
    const recorder = new BatchedUsageRecorder({ registry: makeRegistry(), store: new MemoryUsageStore(), flushIntervalMs: () => 0 });
    expect(() => createVoiceUsageSink(recorder).record({ providerId: "unknown", metric: "voice.minutes", amount: 1, atUtcMs: T0 })).toThrow();
  });
});

describe("voice usage sink: people at once (high-water mark)", () => {
  const PEAK = "voice.peak_participants";
  const rig = (limits: { soft: number | null; hard: number | null } | null = { soft: 80, hard: 100 }) => {
    const registry = makeRegistry();
    registry.declare({ metric: PEAK, provider: "lk", unit: "people", window: "day", label: "People" });
    const store = new MemoryUsageStore();
    const settingsStore = new MemoryUsageSettingsStore();
    const recorder = new BatchedUsageRecorder({ registry, store, flushIntervalMs: () => 0, nowFn: () => T0 });
    const evaluator = new CachedUsageEvaluator({ registry, store, settingsStore, recorder, nowFn: () => T0 });
    return { store, settingsStore, recorder, evaluator, limits };
  };
  const report = (sink: ReturnType<typeof createVoiceUsageSink>, amount: number) => sink.record({ providerId: "lk", metric: PEAK, amount, atUtcMs: T0 });

  it("adds only the rise over the highest count already seen", async () => {
    const { recorder, evaluator } = rig();
    const sink = createVoiceUsageSink(recorder, evaluator);
    await report(sink, 3);
    await report(sink, 2);
    await report(sink, 5);
    await report(sink, 5);
    expect(recorder.pendingAmount(PEAK, "lk")).toBe(5);
    await recorder.flush();
    await report(sink, 4);
    await report(sink, 6);
    expect(recorder.pendingAmount(PEAK, "lk")).toBe(1);
    expect(recorder.flushedAmount(PEAK, "lk")).toBe(5);
  });

  it("starts from what the shared store already holds, so another instance's peak counts", async () => {
    const { recorder, evaluator, store } = rig();
    await store.addUsage([{ metric: PEAK, provider: "lk", window: "day", amount: 40 }], T0);
    const sink = createVoiceUsageSink(recorder, evaluator);
    await report(sink, 30);
    expect(recorder.pendingAmount(PEAK, "lk")).toBe(0);
    await report(sink, 45);
    expect(recorder.pendingAmount(PEAK, "lk")).toBe(5);
  });

  it("falls back to this process's own counts when the limits store cannot be read, and rounds up a fractional report", async () => {
    const { recorder } = rig();
    const broken = { check: () => Promise.reject(new Error("down")) };
    const sink = createVoiceUsageSink(recorder, broken);
    await report(sink, 2.2);
    await report(sink, 2);
    expect(recorder.pendingAmount(PEAK, "lk")).toBe(3);
    const noEvaluator = createVoiceUsageSink(recorder);
    await report(noEvaluator, 4);
    expect(recorder.pendingAmount(PEAK, "lk")).toBe(4);
  });

  it("lets the budget view act on the peak: ok below, switch at the soft limit, exhausted at the hard limit", async () => {
    const { recorder, evaluator, settingsStore } = rig();
    await settingsStore.saveChange({ upsertLimits: [limit({ provider: "lk", metric: PEAK, softLimit: 80, hardLimit: 100 })] });
    const view = createVoiceBudgetView(evaluator, [{ providerId: "lk", capabilities: { audioOnly: true, maxParticipants: null, usageMetric: PEAK } }]);
    const sink = createVoiceUsageSink(recorder, evaluator);
    await report(sink, 10);
    expect(await view.state("lk")).toBe("ok");
    await report(sink, 85);
    expect(await view.state("lk")).toBe("switch");
    await report(sink, 100);
    expect(await view.state("lk")).toBe("exhausted");
  });
});

describe("voice budget view: a provider with two limits", () => {
  it("answers the worst state of its metrics", async () => {
    const registry = makeRegistry();
    registry.declare({ metric: "voice.peak_participants", provider: "voice-a", unit: "people", window: "day", label: "People" });
    const store = new MemoryUsageStore();
    const settingsStore = new MemoryUsageSettingsStore();
    const evaluator = new CachedUsageEvaluator({ registry, store, settingsStore, nowFn: () => T0 });
    await settingsStore.saveChange({
      upsertLimits: [
        limit({ provider: "voice-a", metric: "voice.minutes", softLimit: 80, hardLimit: 100 }),
        limit({ provider: "voice-a", metric: "voice.peak_participants", softLimit: 8, hardLimit: 10 }),
      ],
    });
    const view = createVoiceBudgetView(evaluator, [
      { providerId: "voice-a", capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes", alsoMeasuredIn: ["voice.peak_participants"] } },
    ]);
    expect(await view.state("voice-a")).toBe("ok");
    await store.addUsage([{ metric: "voice.peak_participants", provider: "voice-a", window: "day", amount: 9 }], T0);
    evaluator.invalidate();
    expect(await view.state("voice-a")).toBe("switch");
    await store.addUsage([{ metric: "voice.minutes", provider: "voice-a", window: "month", amount: 75 }], T0);
    await store.addUsage([{ metric: "voice.peak_participants", provider: "voice-a", window: "day", amount: 1 }], T0);
    evaluator.invalidate();
    expect(await view.state("voice-a")).toBe("exhausted");
  });
});

describe("estimated voice data", () => {
  async function counted(participantMinuteKb?: number, metrics: VoiceTransport["capabilities"]["alsoMeasuredIn"] = ["voice.egress_bytes"]) {
    const sent: [string, number][] = [];
    const voice = new VoiceRouter({
      transports: [{ providerId: "voice-a", capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes", alsoMeasuredIn: metrics } } as unknown as VoiceTransport],
      budget: { state: async () => "ok" },
      usage: { record: (event) => void sent.push([event.metric, event.amount]) },
      ...(participantMinuteKb === undefined ? {} : { settings: async () => ({ autoSwitch: true, pauseListenersWhenExhausted: true, priority: [], participantMinuteKb }) }),
    });
    await voice.recordJoinUsage({ providerId: "voice-a", roomRef: "r" } as JoinDescriptor, 90);
    await voice.recordConnectedMinutes("voice-a", 3);
    return sent;
  }

  it("is the counted minutes times the admin's KB per participant minute, on joins and on time connected", async () => {
    expect(await counted(100)).toEqual([["voice.minutes", 2], ["voice.egress_bytes", 200_000], ["voice.minutes", 3], ["voice.egress_bytes", 300_000]]);
  });

  it("starts from the seed of 450 KB, and is not counted for a provider that does not list it", async () => {
    expect((await counted())[1]).toEqual(["voice.egress_bytes", 900_000]);
    expect((await counted(100, [])).map(([metric]) => metric)).toEqual(["voice.minutes", "voice.minutes"]);
  });
});
