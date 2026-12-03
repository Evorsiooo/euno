import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LocalVoiceTransport } from "../../platform/adapters/local/LocalVoiceTransport";
import { planVoice, VoiceRouter, VoiceTransportError } from "../../platform/adapters/voice";
import type { VoiceBudgetState, VoiceUsageEvent } from "../../platform/contracts";

const NOW = 1_700_000_000_000;

const IDS = ["a", "b", "c"];
function states(a: VoiceBudgetState, b: VoiceBudgetState, c: VoiceBudgetState) {
  return { a, b, c };
}
const base = { priority: IDS, usedProviderIds: [] as string[], autoSwitch: true };

describe("planVoice", () => {
  it("starts on the first provider with room", () => {
    expect(planVoice({ ...base, states: states("switch", "ok", "ok"), activeProviderId: null })).toEqual({
      action: "start",
      activeProviderId: "b",
      backupProviderId: null,
      listenersPaused: false,
    });
    expect(planVoice({ ...base, states: states("prepare", "ok", "ok"), activeProviderId: null }).activeProviderId).toBe("a");
  });

  it("starts on the best non-exhausted provider and pauses listeners when nothing has room", () => {
    const plan = planVoice({ ...base, states: states("exhausted", "switch", "exhausted"), activeProviderId: null });
    // "switch" is near the limit but not out: listeners keep voice until it is exhausted.
    expect(plan).toMatchObject({ activeProviderId: "b", listenersPaused: false });
    const all = planVoice({ ...base, states: states("exhausted", "exhausted", "exhausted"), activeProviderId: null });
    expect(all).toMatchObject({ activeProviderId: "a", listenersPaused: true });
    expect(planVoice({ ...base, priority: [], states: {}, activeProviderId: null })).toMatchObject({
      activeProviderId: null,
      listenersPaused: true,
    });
  });

  it("stays when the active provider is fine, or auto-switching is off", () => {
    expect(planVoice({ ...base, states: states("ok", "ok", "ok"), activeProviderId: "a" }).action).toBe("stay");
    const off = planVoice({ ...base, autoSwitch: false, states: states("exhausted", "ok", "ok"), activeProviderId: "a" });
    expect(off).toMatchObject({ action: "stay", activeProviderId: "a", backupProviderId: null, listenersPaused: false });
  });

  it("prepares a backup at the prepare threshold, then switches", () => {
    const prep = planVoice({ ...base, states: states("prepare", "ok", "ok"), activeProviderId: "a", usedProviderIds: ["a"] });
    expect(prep).toMatchObject({ action: "prepare", activeProviderId: "a", backupProviderId: "b" });
    const sw = planVoice({ ...base, states: states("switch", "ok", "ok"), activeProviderId: "a", usedProviderIds: ["a"] });
    expect(sw).toMatchObject({ action: "switch", activeProviderId: "b", backupProviderId: "a", listenersPaused: false });
  });

  it("never switches back within a show and skips full backups", () => {
    const plan = planVoice({ ...base, states: states("ok", "switch", "ok"), activeProviderId: "b", usedProviderIds: ["a", "b"] });
    expect(plan).toMatchObject({ action: "switch", activeProviderId: "c" });
    const none = planVoice({ ...base, states: states("ok", "switch", "exhausted"), activeProviderId: "b", usedProviderIds: ["a", "b"] });
    expect(none).toMatchObject({ action: "stay", activeProviderId: "b", listenersPaused: false });
  });

  it("pauses listeners only when the active provider is exhausted and no backup has room", () => {
    const plan = planVoice({ ...base, states: states("exhausted", "exhausted", "switch"), activeProviderId: "a", usedProviderIds: ["a"] });
    expect(plan).toMatchObject({ action: "stay", activeProviderId: "a", listenersPaused: true });
    const missing = planVoice({ ...base, states: {}, activeProviderId: "a" });
    expect(missing.listenersPaused).toBe(true);
  });

  it("holds its invariants for any inputs", () => {
    const state = fc.constantFrom<VoiceBudgetState>("ok", "prepare", "switch", "exhausted");
    fc.assert(
      fc.property(
        fc.tuple(state, state, state),
        fc.constantFrom<string | null>(null, "a", "b", "c"),
        fc.subarray(IDS),
        fc.boolean(),
        ([sa, sb, sc], active, used, autoSwitch) => {
          const plan = planVoice({ priority: IDS, states: states(sa, sb, sc), activeProviderId: active, usedProviderIds: used, autoSwitch });
          // A configured provider always serves the DJ.
          expect(plan.activeProviderId).not.toBeNull();
          // A backup differs from the active provider unless it is the one being left.
          if (plan.action === "prepare") expect(plan.backupProviderId).not.toBe(plan.activeProviderId);
          // Never move back to a provider already used.
          if (plan.action === "switch") expect(used).not.toContain(plan.activeProviderId);
          // With switching off, the active provider never changes.
          if (!autoSwitch && active !== null) expect(plan.activeProviderId).toBe(active);
        },
      ),
    );
  });
});

function router(budget: Record<string, VoiceBudgetState>, usage: VoiceUsageEvent[] = [], failing: string[] = []) {
  const make = (id: string) => {
    const t = new LocalVoiceTransport({ providerId: id, nowFn: () => NOW });
    if (failing.includes(id)) {
      t.createJoin = async () => {
        throw new VoiceTransportError("unavailable", "down");
      };
    }
    return t;
  };
  return new VoiceRouter({
    transports: [make("a"), make("b")],
    budget: { state: async (id) => budget[id] ?? "exhausted" },
    usage: { record: (e) => void usage.push(e) },
    nowFn: () => NOW,
  });
}
const SHOW = { channelId: "c", sessionId: "s", activeProviderId: null, usedProviderIds: [], rooms: {} };
const REQ = { participantId: "u", ttlSeconds: 60 };

describe("VoiceRouter", () => {
  it("opens a room on the planned provider and records it in the show state", async () => {
    const r = router({ a: "ok", b: "ok" });
    const res = await r.join(SHOW, { ...REQ, role: "listener" }, true);
    expect(res.kind).toBe("joined");
    if (res.kind !== "joined") return;
    expect(res.descriptor.providerId).toBe("a");
    expect(res.state).toMatchObject({ activeProviderId: "a", usedProviderIds: ["a"], rooms: { a: res.descriptor.roomRef } });
    const again = await r.join(res.state, { ...REQ, role: "guest" }, true);
    if (again.kind !== "joined") throw new Error("expected join");
    expect(again.descriptor.roomRef).toBe(res.descriptor.roomRef);
    expect(again.state.usedProviderIds).toEqual(["a"]);
  });

  it("pauses listeners but never the DJ when budget is exhausted", async () => {
    const r = router({ a: "exhausted", b: "exhausted" });
    expect((await r.join(SHOW, { ...REQ, role: "listener" }, true)).kind).toBe("paused");
    expect((await r.join(SHOW, { ...REQ, role: "guest" }, true)).kind).toBe("paused");
    for (const role of ["host", "cohost"] as const) {
      expect((await r.join(SHOW, { ...REQ, role }, true)).kind).toBe("joined");
    }
  });

  it("tries other providers for a DJ when the first fails, but not for listeners", async () => {
    const r = router({ a: "ok", b: "ok" }, [], ["a"]);
    const dj = await r.join(SHOW, { ...REQ, role: "host" }, true);
    if (dj.kind !== "joined") throw new Error("expected join");
    expect(dj.descriptor.providerId).toBe("b");
    // Listeners see "paused" on a provider failure, not an error.
    expect((await r.join(SHOW, { ...REQ, role: "listener" }, true)).kind).toBe("paused");
    const allDown = router({ a: "ok", b: "ok" }, [], ["a", "b"]);
    await expect(allDown.join(SHOW, { ...REQ, role: "host" }, true)).rejects.toMatchObject({ message: "Voice is unavailable right now." });
  });

  it("joins a named backup without changing the active provider", async () => {
    const r = router({ a: "prepare", b: "ok" });
    const first = await r.join(SHOW, { ...REQ, role: "host" }, true);
    if (first.kind !== "joined") throw new Error("expected join");
    const plan = await r.plan(first.state, true);
    expect(plan).toMatchObject({ action: "prepare", backupProviderId: "b" });
    const warm = await r.joinOn(first.state, "b", { ...REQ, role: "host" });
    if (warm.kind !== "joined") throw new Error("expected join");
    expect(warm.state.activeProviderId).toBe("a");
    // Warming a backup does not make it "used": it can still become the switch target.
    expect(warm.state.usedProviderIds).toEqual(["a"]);
    await expect(r.joinOn(first.state, "zzz", { ...REQ, role: "host" })).rejects.toMatchObject({ kind: "invalid_request" });
  });

  it("forwards usage with the provider's metric and rejects bad reports", async () => {
    const events: VoiceUsageEvent[] = [];
    const r = router({ a: "ok", b: "ok" }, events);
    await r.recordUsage("a", 3.5);
    await r.recordUsage("a", 0);
    expect(events).toEqual([{ providerId: "a", metric: "voice.minutes", amount: 3.5, atUtcMs: NOW }]);
    await expect(r.recordUsage("a", -1)).rejects.toBeInstanceOf(VoiceTransportError);
    await expect(r.recordUsage("a", Number.NaN)).rejects.toBeInstanceOf(VoiceTransportError);
    await expect(r.recordUsage("nope", 1)).rejects.toBeInstanceOf(VoiceTransportError);
  });

  it("rejects an empty or duplicate provider list", () => {
    const budget = { state: async () => "ok" as const };
    expect(() => new VoiceRouter({ transports: [], budget })).toThrow(VoiceTransportError);
    const t = new LocalVoiceTransport();
    expect(() => new VoiceRouter({ transports: [t, t], budget })).toThrow(VoiceTransportError);
  });
});
