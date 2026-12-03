import { describe, expect, it } from "vitest";
import { LocalVoiceTransport } from "../../platform/adapters/local/LocalVoiceTransport";
import { VoiceRouter, VoiceTransportError, type VoiceSessionState } from "../../platform/adapters/voice";
import type { VoiceBudgetState, VoiceUsageSink } from "../../platform/contracts";

const NOW = 1_700_000_000_000;
const SHOW: VoiceSessionState = { channelId: "c", sessionId: "s", activeProviderId: null, usedProviderIds: [], rooms: {} };
const DJ = { participantId: "dj", role: "host", ttlSeconds: 60 } as const;
const LISTENER = { participantId: "l1", role: "listener", ttlSeconds: 60 } as const;

function setup(opts: { usage?: VoiceUsageSink; throwingBudget?: boolean } = {}) {
  const budget: Record<string, VoiceBudgetState> = { a: "ok", b: "ok", c: "ok" };
  const logs: string[] = [];
  const router = new VoiceRouter({
    transports: ["a", "b", "c"].map((id) => new LocalVoiceTransport({ providerId: id, nowFn: () => NOW })),
    budget: {
      state: async (id) => {
        if (opts.throwingBudget) throw new Error("limits store down");
        return budget[id] ?? "exhausted";
      },
    },
    ...(opts.usage ? { usage: opts.usage } : {}),
    log: (d) => logs.push(d),
    nowFn: () => NOW,
  });
  return { router, budget, logs };
}

async function joined(p: ReturnType<VoiceRouter["join"]>): Promise<VoiceSessionState> {
  const res = await p;
  if (res.kind !== "joined") throw new Error("expected join");
  return res.state;
}

describe("voice show flow: prepare, pre-warm, switch", () => {
  it("moves to the warmed backup, then to the next, and never back", async () => {
    const { router, budget } = setup();
    let state = await joined(router.join(SHOW, DJ, true));
    expect(state).toMatchObject({ activeProviderId: "a", usedProviderIds: ["a"] });

    budget.a = "prepare";
    const prep = await router.plan(state, true);
    expect(prep).toMatchObject({ action: "prepare", activeProviderId: "a", backupProviderId: "b" });
    state = await joined(router.joinOn(state, "b", DJ));
    expect(state).toMatchObject({ activeProviderId: "a", usedProviderIds: ["a"] });

    budget.a = "switch";
    const sw = await router.plan(state, true);
    expect(sw).toMatchObject({ action: "switch", activeProviderId: "b", backupProviderId: "a", listenersPaused: false });
    const moved = await router.join(state, LISTENER, true);
    if (moved.kind !== "joined") throw new Error("expected join");
    expect(moved.descriptor.providerId).toBe("b");
    expect(moved.descriptor.roomRef).toBe(state.rooms.b);
    expect(moved.state).toMatchObject({ activeProviderId: "b", usedProviderIds: ["a", "b"] });
    state = moved.state;

    // a recovers, b fills up: the show goes to c, never back to a.
    budget.a = "ok";
    budget.b = "switch";
    const next = await router.plan(state, true);
    expect(next).toMatchObject({ action: "switch", activeProviderId: "c" });
    budget.c = "exhausted";
    expect(await router.plan(state, true)).toMatchObject({ action: "stay", activeProviderId: "b", listenersPaused: false });
    budget.b = "exhausted";
    expect(await router.plan(state, true)).toMatchObject({ activeProviderId: "b", listenersPaused: true });
    expect((await router.join(state, LISTENER, true)).kind).toBe("paused");
    expect((await router.join(state, DJ, true)).kind).toBe("joined");
  });

  it("commits a DJ failover as a switch", async () => {
    const { router } = setup();
    const start = await joined(router.join(SHOW, DJ, true));
    const after = router.commitSwitch(start, "c");
    expect(after).toMatchObject({ activeProviderId: "c", usedProviderIds: ["a", "c"] });
    expect(router.commitSwitch(after, "c").usedProviderIds).toEqual(["a", "c"]);
  });
});

describe("voice router failure handling", () => {
  it("fails open when the budget view throws, so the DJ is never cut", async () => {
    const { router, logs } = setup({ throwingBudget: true });
    const res = await router.join(SHOW, DJ, true);
    expect(res.kind).toBe("joined");
    expect(logs.some((l) => l.startsWith("budget read failed"))).toBe(true);
    expect(logs.join(" ")).not.toContain("limits store down");
  });

  it("lets a failing usage sink propagate to the caller", async () => {
    const { router } = setup({
      usage: {
        record: () => {
          throw new Error("sink down");
        },
      },
    });
    await expect(router.recordUsage("a", 1)).rejects.toThrow("sink down");
  });

  it("logs provider failure detail for the DJ failover path", async () => {
    const logs: string[] = [];
    const a = new LocalVoiceTransport({ providerId: "a" });
    a.createJoin = async () => {
      throw new VoiceTransportError("unavailable", "HTTP 503");
    };
    const failing = new VoiceRouter({
      transports: [a, new LocalVoiceTransport({ providerId: "b" })],
      budget: { state: async () => "ok" },
      log: (d) => logs.push(d),
    });
    const res = await failing.join(SHOW, DJ, true);
    if (res.kind !== "joined") throw new Error("expected join");
    expect(res.descriptor.providerId).toBe("b");
    expect(res.state).toMatchObject({ activeProviderId: "b", usedProviderIds: ["b"] });
    expect(logs).toContain("join on a failed: HTTP 503");
  });

  it("tries unused providers before used ones when the DJ's provider fails", async () => {
    const b = new LocalVoiceTransport({ providerId: "b" });
    b.createJoin = async () => {
      throw new VoiceTransportError("unavailable", "HTTP 503");
    };
    const router = new VoiceRouter({
      transports: [new LocalVoiceTransport({ providerId: "a" }), b, new LocalVoiceTransport({ providerId: "c" })],
      budget: { state: async () => "ok" },
    });
    const state: VoiceSessionState = { ...SHOW, activeProviderId: "b", usedProviderIds: ["a", "b"] };
    const res = await router.join(state, DJ, true);
    if (res.kind !== "joined") throw new Error("expected join");
    expect(res.descriptor.providerId).toBe("c");
  });
});
