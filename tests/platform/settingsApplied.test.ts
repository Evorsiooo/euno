import { describe, expect, it } from "vitest";
import { WebCryptoAuthProvider } from "../../platform/adapters/auth";
import { RealtimeKitVoiceTransport, type VoiceProviderTuning } from "../../platform/adapters/cloudflare/RealtimeKitVoiceTransport";
import { TurnstileBotGuard } from "../../platform/adapters/cloudflare/TurnstileBotGuard";
import { CleanupTrigger } from "../../platform/adapters/cleanup";
import { LocalDatabase } from "../../platform/adapters/local";
import { LocalVoiceTransport } from "../../platform/adapters/local/LocalVoiceTransport";
import {
  BatchedUsageRecorder,
  CachedUsageEvaluator,
  MemoryUsageSettingsStore,
  MemoryUsageStore,
} from "../../platform/adapters/usage";
import { createVoiceBudgetView, planVoice, VoiceRouter, type VoiceRouterSettings } from "../../platform/adapters/voice";
import type { VoiceBudgetState } from "../../platform/contracts";
import { SERVER_GROUP, VOICE_GROUP } from "../../platform/settings";
import { createUsageRuntime } from "../../worker/services";
import { T0, limit, makeRegistry, settings } from "./usageHelpers";
import { openTestDatabase } from "../worker/support/services";

const NOW = 1_700_000_000_000;

describe("voice settings", () => {
  const base = { priority: ["a", "b"], usedProviderIds: [] as string[], autoSwitch: true };

  it("pause rule: off means listeners are never paused for budget", () => {
    const states = { a: "exhausted", b: "exhausted" } as const;
    expect(planVoice({ ...base, states, activeProviderId: "a" }).listenersPaused).toBe(true);
    expect(planVoice({ ...base, states, activeProviderId: "a", pauseListenersWhenExhausted: true }).listenersPaused).toBe(true);
    expect(planVoice({ ...base, states, activeProviderId: "a", pauseListenersWhenExhausted: false }).listenersPaused).toBe(false);
    expect(planVoice({ ...base, states, activeProviderId: null, pauseListenersWhenExhausted: false }).listenersPaused).toBe(false);
  });

  async function budget(used: number, percent: number | undefined, over: { hard?: number | null; limitsEnabled?: boolean } = {}) {
    const store = new MemoryUsageStore();
    await store.addUsage([{ metric: "voice.minutes", provider: "voice-a", window: "month", amount: used }], T0);
    const settingsStore = new MemoryUsageSettingsStore();
    await settingsStore.saveChange({
      settings: settings({ limitsEnabled: over.limitsEnabled ?? true }),
      upsertLimits: [limit({ provider: "voice-a", metric: "voice.minutes", softLimit: 80, hardLimit: over.hard === undefined ? 100 : over.hard })],
    });
    const evaluator = new CachedUsageEvaluator({ registry: makeRegistry(), store, settingsStore, nowFn: () => T0 });
    const transports = [{ providerId: "voice-a", capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes" as const } }];
    return createVoiceBudgetView(evaluator, transports, percent === undefined ? undefined : () => percent);
  }

  it("prepare: starts at the admin percent of the hard limit, below the switch point", async () => {
    expect(await (await budget(69, undefined)).state("voice-a")).toBe("ok");
    expect(await (await budget(70, undefined)).state("voice-a")).toBe("prepare");
    expect(await (await budget(79, undefined)).state("voice-a")).toBe("prepare");
    expect(await (await budget(80, undefined)).state("voice-a")).toBe("switch");
    expect(await (await budget(40, 50)).state("voice-a")).toBe("ok");
    expect(await (await budget(50, 50)).state("voice-a")).toBe("prepare");
    expect(VOICE_GROUP.defaults.prepareAtPercent).toBe(70);
  });

  it("prepare: needs a hard limit and enforced limits", async () => {
    expect(await (await budget(75, undefined, { hard: null })).state("voice-a")).toBe("ok");
    expect(await (await budget(75, undefined, { limitsEnabled: false })).state("voice-a")).toBe("ok");
  });

  function router(settingsNow: () => VoiceRouterSettings, states: Record<string, VoiceBudgetState>) {
    return new VoiceRouter({
      transports: [new LocalVoiceTransport({ providerId: "a", nowFn: () => NOW }), new LocalVoiceTransport({ providerId: "b", nowFn: () => NOW })],
      budget: { state: async (id) => states[id] ?? "exhausted" },
      settings: async () => settingsNow(),
      nowFn: () => NOW,
    });
  }
  const SHOW = { channelId: "c", sessionId: "s", activeProviderId: null, usedProviderIds: [], rooms: {} };
  const REQ = { participantId: "u", ttlSeconds: 60 };

  it("router: the admin's priority decides the provider, and a saved change applies on the next call", async () => {
    let current: VoiceRouterSettings = { autoSwitch: true, pauseListenersWhenExhausted: true, priority: ["b", "a"] };
    const r = router(() => current, { a: "ok", b: "ok" });
    const first = await r.join(SHOW, { ...REQ, role: "host" });
    expect(first.kind === "joined" && first.descriptor.providerId).toBe("b");
    current = { ...current, priority: ["a", "b"] };
    const second = await r.join(SHOW, { ...REQ, role: "host" });
    expect(second.kind === "joined" && second.descriptor.providerId).toBe("a");
    // A provider the admin did not list is still used, after the listed ones; an unknown id is ignored.
    current = { ...current, priority: ["zzz", "b"] };
    expect((await r.plan(SHOW)).activeProviderId).toBe("b");
    current = { ...current, priority: [] };
    expect((await r.plan(SHOW)).activeProviderId).toBe("a");
  });

  it("router: auto-switch and pause rule come from the settings unless a call overrides auto-switch", async () => {
    let current: VoiceRouterSettings = { autoSwitch: true, pauseListenersWhenExhausted: true, priority: ["a", "b"] };
    const r = router(() => current, { a: "switch", b: "ok" });
    const live = { ...SHOW, activeProviderId: "a", usedProviderIds: ["a"] };
    expect((await r.plan(live)).action).toBe("switch");
    current = { ...current, autoSwitch: false };
    expect((await r.plan(live)).action).toBe("stay");
    expect((await r.plan(live, true)).action).toBe("switch");
    current = { ...current, autoSwitch: true };
    const full = router(() => current, { a: "exhausted", b: "exhausted" });
    expect(await full.join(live, { ...REQ, role: "listener" })).toMatchObject({ kind: "paused" });
    current = { ...current, pauseListenersWhenExhausted: false };
    expect(await full.join(live, { ...REQ, role: "listener" })).toMatchObject({ kind: "joined" });
  });

  it("router: falls back to the order of its transports when the settings cannot be read", async () => {
    const logs: string[] = [];
    const r = new VoiceRouter({
      transports: [new LocalVoiceTransport({ providerId: "a" }), new LocalVoiceTransport({ providerId: "b" })],
      budget: { state: async () => "ok" },
      settings: () => Promise.reject(new Error("down")),
      log: (d) => logs.push(d),
    });
    expect((await r.plan(SHOW)).activeProviderId).toBe("a");
    expect(logs).toEqual(["voice settings read failed; using the starting order"]);
  });

  describe("provider calls", () => {
    const PRESETS = { host: "h", cohost: "c", guest: "g", listener: "l" };
    const tuning = (over: Partial<VoiceProviderTuning> = {}): (() => Promise<VoiceProviderTuning>) => () =>
      Promise.resolve({ ...VOICE_GROUP.defaults, ...over });
    const make = (fetchFn: typeof fetch, t?: () => Promise<VoiceProviderTuning>) =>
      new RealtimeKitVoiceTransport({ accountId: "a", appId: "b", apiToken: "c", presets: PRESETS, fetchFn, nowFn: () => NOW, ...(t ? { tuning: t } : {}) });
    const status = (code: number): typeof fetch => async () => new Response("x", { status: code });

    it("which statuses count as unavailable is a setting", async () => {
      expect(await make(status(429)).openRoom({ channelId: "c", sessionId: "s" }).catch((e: { kind: string }) => e.kind)).toBe("unavailable");
      expect(await make(status(404)).openRoom({ channelId: "c", sessionId: "s" }).catch((e: { kind: string }) => e.kind)).toBe("rejected");
      expect(await make(status(404), tuning({ unavailableStatuses: [404] })).openRoom({ channelId: "c", sessionId: "s" }).catch((e: { kind: string }) => e.kind)).toBe("unavailable");
      expect(await make(status(429), tuning({ unavailableStatuses: [] })).openRoom({ channelId: "c", sessionId: "s" }).catch((e: { kind: string }) => e.kind)).toBe("rejected");
      expect(await make(status(503), tuning({ unavailableFromStatus: 504 })).openRoom({ channelId: "c", sessionId: "s" }).catch((e: { kind: string }) => e.kind)).toBe("rejected");
    });

    it("the longest token life is a setting", async () => {
      const ok: typeof fetch = async () => Response.json({ success: true, data: { token: "t" } });
      const request = { roomRef: "r", participantId: "u", role: "host" as const };
      await expect(make(ok, tuning({ maxTokenLifeSeconds: 100 })).createJoin({ ...request, ttlSeconds: 101 })).rejects.toMatchObject({ kind: "invalid_request" });
      await expect(make(ok, tuning({ maxTokenLifeSeconds: 100 })).createJoin({ ...request, ttlSeconds: 100 })).resolves.toMatchObject({ token: "t" });
      await expect(make(ok).createJoin({ ...request, ttlSeconds: 100 * 24 * 60 * 60 })).resolves.toMatchObject({ token: "t" });
    });

    it("the request timeout is a setting, read on every call", async () => {
      let signalSeen: AbortSignal | undefined;
      const hang: typeof fetch = (_input, init) => {
        signalSeen = init?.signal ?? undefined;
        return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      };
      const started = Date.now();
      const kind = await make(hang, tuning({ requestTimeoutMs: 100 })).openRoom({ channelId: "c", sessionId: "s" }).catch((e: { kind: string }) => e.kind);
      expect(kind).toBe("unavailable");
      expect(signalSeen?.aborted).toBe(true);
      expect(Date.now() - started).toBeLessThan(2_000);
    });
  });
});

describe("auth settings", () => {
  const session = { cookieName: "s", sessionSecret: "x".repeat(40), ttlSeconds: 3600, secure: true, sameSite: "Lax", path: "/" } as const;
  const tuning = (iterations: number, max: number, skew = 30) => () =>
    Promise.resolve({ pbkdf2Iterations: iterations, pbkdf2MaxAcceptedIterations: max, tokenClockSkewSeconds: skew });

  it("password rounds follow the setting, and the host ceiling wins over it", async () => {
    expect((await new WebCryptoAuthProvider({ session, tuning: tuning(2_000, 5_000) }).hashPassword("pw")).split("$")[1]).toBe("2000");
    expect((await new WebCryptoAuthProvider({ session, tuning: tuning(2_000, 5_000), pbkdf2IterationsCeiling: 1_500 }).hashPassword("pw")).split("$")[1]).toBe("1500");
  });

  it("the highest accepted stored hash follows the setting", async () => {
    const hash = await new WebCryptoAuthProvider({ session, tuning: tuning(3_000, 3_000) }).hashPassword("pw");
    expect(await new WebCryptoAuthProvider({ session, tuning: tuning(1_000, 3_000) }).verifyPassword("pw", hash)).toBe(true);
    expect(await new WebCryptoAuthProvider({ session, tuning: tuning(1_000, 2_999) }).verifyPassword("pw", hash)).toBe(false);
    expect(await new WebCryptoAuthProvider({ session, tuning: tuning(3_000, 3_000), pbkdf2IterationsCeiling: 2_000 }).verifyPassword("pw", hash)).toBe(false);
  });

  it("rounds above the old 100,000 limit work when the host allows them", async () => {
    const provider = new WebCryptoAuthProvider({ session, tuning: tuning(120_000, 120_000) });
    const hash = await provider.hashPassword("pw");
    expect(hash.split("$")[1]).toBe("120000");
    expect(await provider.verifyPassword("pw", hash)).toBe(true);
  });

  it("the token clock skew follows the setting", async () => {
    let now = NOW;
    const make = (skew: number) => new WebCryptoAuthProvider({ session, tuning: tuning(1_000, 1_000, skew), nowFn: () => now });
    const cookie = await make(30).issueSessionCookie({ userId: "u", role: "admin", channels: { kind: "all" } }, NOW + 60_000);
    const request = new Request("https://x.test/", { headers: { cookie: cookie.split(";")[0] ?? "" } });
    expect((await make(30).verifyRequest(request)).authenticated).toBe(false);
    expect((await make(61).verifyRequest(request)).authenticated).toBe(true);
    now += 0;
  });
});

describe("timing settings", () => {
  it("Turnstile timeout is read on every check", async () => {
    let timeout = 50;
    const guard = new TurnstileBotGuard({
      secretKey: "s",
      timeoutMsFn: () => Promise.resolve(timeout),
      fetchFn: (_input, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
    });
    const verify = () => guard.verifyToken("t", "actor");
    const started = Date.now();
    expect((await verify()).verified).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
    timeout = 80;
    expect((await verify()).verified).toBe(false);
  });

  it("cleanup looks again after the admin's re-read time", async () => {
    let now = NOW;
    let reread = 5_000;
    const db = new LocalDatabase();
    db.execRaw("CREATE TABLE app_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at_utc_ms INTEGER NOT NULL)");
    let loads = 0;
    const trigger = new CleanupTrigger({
      db,
      settings: { load: async () => { loads += 1; return { enabled: false, intervalSeconds: 600, batchSize: 1, maxBatchesPerRun: 1, expiryGraceSeconds: 0 }; }, save: async () => undefined },
      sweep: async () => ({ expiredUploadsSwept: 0, staleLeasesCleared: 0, expiredRateLimitsCleared: 0 }),
      log: () => undefined,
      nowFn: () => now,
      refreshMs: () => Promise.resolve(reread),
    });
    await trigger.poke();
    now += 4_000;
    await trigger.poke();
    expect(loads).toBe(1);
    now += 1_500;
    await trigger.poke();
    expect(loads).toBe(2);
    reread = 60_000;
    await trigger.poke();
    now += 30_000;
    await trigger.poke();
    expect(loads).toBe(3);
  });

  it("usage retry wait stays between the admin's bounds", async () => {
    let now = T0;
    let reads = 0;
    const settingsStore = new MemoryUsageSettingsStore();
    settingsStore.loadSettings = () => {
      reads += 1;
      return Promise.reject(new Error("down"));
    };
    const evaluator = new CachedUsageEvaluator({
      registry: makeRegistry(),
      store: new MemoryUsageStore(),
      settingsStore,
      nowFn: () => now,
      retryBoundsSeconds: () => Promise.resolve({ min: 100, max: 200 }),
    });
    const check = () => evaluator.check({ metric: "db.rows_written", provider: "db-a" }).catch(() => null);
    await check();
    expect(reads).toBe(1);
    now += 99_000;
    await check();
    expect(reads).toBe(1);
    now += 2_000;
    await check();
    expect(reads).toBe(2);
  });

  it("the first usage flush waits the server setting until the usage settings load", async () => {
    const runtime = createUsageRuntime({ registry: makeRegistry(), store: new MemoryUsageStore(), presets: [], openDatabase: openTestDatabase });
    await runtime.settings.save("server", { ...SERVER_GROUP.defaults, usageFirstFlushSeconds: 77 });
    expect(runtime.settings.peek("server").usageFirstFlushSeconds).toBe(77);
    expect(runtime.recorder).toBeInstanceOf(BatchedUsageRecorder);
  });
});
