import { describe, expect, it, vi } from "vitest";
import { studioApi, type Send } from "../../app/features/studio/model/api";
import { createStudioSession, type LiveMemory } from "../../app/features/studio/model/session";

type Call = { path: string; body: Record<string, unknown> };
type Answer = { status: number; body: unknown } | null;

/** A fake server with one lease and one show. `override` answers a path once. */
function setup() {
  const calls: Call[] = [];
  const next = new Map<string, Answer[]>();
  const override = (path: string, answer: Answer) => next.set(path, [...(next.get(path) ?? []), answer]);
  const lease = { status: 200, body: { ok: true, lease: { epoch: 3 }, ttlSeconds: 30 } };
  const send: Send = (_method, path, body) => {
    const key = path.split("?")[0] ?? path;
    calls.push({ path: key, body: (body ?? {}) as Record<string, unknown> });
    const queued = next.get(key);
    if (queued !== undefined && queued.length > 0) return Promise.resolve(queued.shift() ?? null);
    if (key === "/api/studio/command") return Promise.resolve({ status: 200, body: { ok: true, sessionId: "s1", seq: 1 } });
    if (key === "/api/studio/sync") return Promise.resolve({ status: 200, body: { status: "ok", live: true, sessionId: "s1" } });
    return Promise.resolve(lease);
  };
  const clock = { now: 1_000_000 };
  const timers: { work: () => void; ms: number }[] = [];
  const current = () => timers.at(-1) ?? null;
  let memory: LiveMemory | null = null;
  const remembered = { read: () => memory, write: (value: LiveMemory | null) => void (memory = value) };
  const session = createStudioSession({
    api: studioApi("default", send),
    remembered,
    now: () => clock.now,
    setTimer: (work, ms) => {
      const timer = { work, ms };
      timers.push(timer);
      return () => void timers.splice(timers.indexOf(timer) >>> 0, 1);
    },
  });
  /** Moves the clock to the pending timer and lets its request finish. */
  const tick = async () => {
    const pending = current();
    if (pending === null) throw new Error("no timer");
    clock.now += pending.ms;
    pending.work();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { session, calls, override, tick, clock, remembered, timer: current, send };
}

const paths = (calls: readonly Call[]) => calls.map((c) => c.path.replace("/api/studio/", ""));

describe("going live", () => {
  it("takes the lease, starts the show and renews half way through", async () => {
    const t = setup();
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state()).toMatchObject({ phase: "live", reconnectUntilMs: null });
    expect(paths(t.calls)).toEqual(["lease/acquire", "command"]);
    expect(t.calls[1]?.body).toEqual({ channelId: "default", epoch: 3, command: { type: "broadcast.start", payload: { mode: "voice_over_autodj" } } });
    expect(t.timer()?.ms).toBe(15_000);
    await t.tick();
    expect(paths(t.calls).at(-1)).toBe("lease/renew");
  });

  it("says when another DJ is live, and takes over only when asked", async () => {
    const t = setup();
    t.override("/api/studio/lease/acquire", { status: 409, body: null });
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state()).toEqual({ phase: "off", problem: "other_dj" });
    await t.session.takeOver("voice_over_autodj");
    expect(t.session.state().phase).toBe("live");
    expect(t.calls.find((c) => c.path.endsWith("release"))?.body).toEqual({ channelId: "default", force: true });
  });

  it("says it is not the DJ's time, and ends the show when their time runs out", async () => {
    const t = setup();
    const notScheduled = { status: 403, body: { error: { code: "NOT_SCHEDULED" } } };
    t.override("/api/studio/lease/acquire", notScheduled);
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state()).toEqual({ phase: "off", problem: "unscheduled" });
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state().phase).toBe("live");
    t.override("/api/studio/lease/renew", notScheduled);
    await t.tick();
    expect(t.session.state()).toEqual({ phase: "off", problem: "time_up" });
  });

  it("gives the lease back when the show cannot start", async () => {
    const t = setup();
    t.override("/api/studio/command", { status: 503, body: null });
    t.override("/api/studio/sync", { status: 200, body: { status: "none" } });
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state()).toEqual({ phase: "off", problem: "failed" });
    expect(paths(t.calls).at(-1)).toBe("lease/release");
  });

  it("starts once when pressed twice", async () => {
    const t = setup();
    await Promise.all([t.session.goLive("voice_over_autodj"), t.session.goLive("voice_over_autodj")]);
    expect(paths(t.calls)).toEqual(["lease/acquire", "command"]);
  });
});

describe("while live", () => {
  const live = async () => {
    const t = setup();
    await t.session.goLive("voice_over_autodj");
    return t;
  };

  it("counts down while the server is out of reach, then gives the show up", async () => {
    const t = await live();
    for (let i = 0; i < 40; i += 1) t.override("/api/studio/lease/renew", null);
    await t.tick();
    expect(t.session.state()).toMatchObject({ phase: "live", reconnectUntilMs: 1_030_000 });
    while (t.session.state().phase === "live") await t.tick();
    expect(t.session.state()).toEqual({ phase: "off", problem: "lost" });
    expect(t.clock.now).toBeGreaterThanOrEqual(1_030_000);
    expect(t.timer()).toBeNull();
  });

  it("recovers when the server answers again", async () => {
    const t = await live();
    t.override("/api/studio/lease/renew", null);
    await t.tick();
    await t.tick();
    expect(t.session.state()).toMatchObject({ phase: "live", reconnectUntilMs: null });
  });

  it("is lost when someone else takes over", async () => {
    const t = await live();
    t.override("/api/studio/lease/renew", { status: 409, body: null });
    await t.tick();
    expect(t.session.state()).toEqual({ phase: "off", problem: "lost" });
  });

  it("sends commands in order with the lease number and session", async () => {
    const t = await live();
    const skip = { type: "autodj.skip", payload: {} };
    expect(await Promise.all([t.session.run(skip), t.session.run(skip)])).toEqual([true, true]);
    expect(t.calls.at(-1)?.body).toEqual({ channelId: "default", epoch: 3, sessionId: "s1", command: skip });
    t.override("/api/studio/command", { status: 503, body: null });
    expect(await t.session.run(skip)).toBe(false);
    expect(t.session.state()).toMatchObject({ phase: "live", commandFailed: true });
    t.override("/api/studio/command", { status: 409, body: null });
    await t.session.run(skip);
    expect(t.session.state()).toEqual({ phase: "off", problem: "lost" });
    expect(await t.session.run(skip)).toBe(false);
  });

  it("stays live if ending fails, and ends on the next try", async () => {
    const t = await live();
    t.override("/api/studio/command", null);
    await t.session.end();
    expect(t.session.state()).toMatchObject({ phase: "live", ending: false });
    await t.session.end();
    expect(t.session.state()).toEqual({ phase: "off", problem: null });
    expect(paths(t.calls).at(-1)).toBe("lease/release");
    expect(t.remembered.read()).toBeNull();
  });
});

describe("what must not drop a running show", () => {
  const refused = { status: 409, body: { ok: false, error: { code: "STUDIO_STATE" } } };

  it("leaves the lease alone when the show is already live in another tab", async () => {
    const t = setup();
    t.override("/api/studio/command", refused);
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state()).toEqual({ phase: "off", problem: "live_elsewhere" });
    expect(paths(t.calls)).not.toContain("lease/release");
    t.override("/api/studio/command", { status: 503, body: null });
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state()).toEqual({ phase: "off", problem: "live_elsewhere" });
    expect(paths(t.calls)).not.toContain("lease/release");
  });

  it("keeps the memory of the show when a reload happens without network", async () => {
    const t = setup();
    t.remembered.write({ sinceMs: 5, leaseMs: 20_000 });
    t.override("/api/studio/sync", null);
    await t.session.resume();
    expect(t.remembered.read()).toEqual({ sinceMs: 5, leaseMs: 20_000 });
    await t.session.resume();
    expect(t.session.state()).toMatchObject({ phase: "live" });
  });

  it("goes back to the show rather than starting over it, when Go live is pressed after that", async () => {
    const t = setup();
    t.remembered.write({ sinceMs: 5, leaseMs: 20_000 });
    t.override("/api/studio/sync", null);
    await t.session.resume();
    expect(t.session.state()).toEqual({ phase: "off", problem: "rejoining" });
    await t.session.goLive("voice_over_autodj");
    expect(t.session.state()).toMatchObject({ phase: "live", sinceMs: 5 });
    expect(paths(t.calls)).not.toContain("command");
  });

  it("sends one forced release when take over is pressed twice", async () => {
    const t = setup();
    await Promise.all([t.session.takeOver("voice_over_autodj"), t.session.takeOver("voice_over_autodj")]);
    expect(paths(t.calls).filter((p) => p === "lease/release")).toHaveLength(1);
  });
});

describe("after a reload", () => {
  it("carries on only in a tab that was live, while the show is still ours", async () => {
    const t = setup();
    await t.session.resume();
    expect(t.calls).toEqual([]);
    t.remembered.write({ sinceMs: 5, leaseMs: 20_000 });
    await t.session.resume();
    expect(t.session.state()).toMatchObject({ phase: "live", sinceMs: 5 });
  });

  it("says the show is over when it is", async () => {
    const t = setup();
    const gone = vi.fn();
    t.session.subscribe(gone);
    t.remembered.write({ sinceMs: 5, leaseMs: 20_000 });
    t.override("/api/studio/sync", { status: 200, body: { status: "ok", live: false, sessionId: "s1" } });
    await t.session.resume();
    expect(t.session.state()).toEqual({ phase: "off", problem: "lost" });
    expect(paths(t.calls)).toEqual(["sync"]);
    expect(gone).toHaveBeenCalled();
  });
});
