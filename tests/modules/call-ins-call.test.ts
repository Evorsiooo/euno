import { describe, expect, it, vi } from "vitest";
import { createCall, type CallDeps } from "../../modules/call-ins/model/call";
import type { Mine } from "../../modules/call-ins/model/api";

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

function setup(over: Partial<CallDeps> = {}) {
  const copies: { enabled: boolean; stop: () => void }[] = [];
  const track = {
    enabled: true,
    stop: vi.fn(),
    clone: () => {
      const copy = { enabled: true, stop: vi.fn() };
      copies.push(copy);
      return copy;
    },
  };
  const publisher = { connect: vi.fn(() => Promise.resolve()), disconnect: vi.fn(() => Promise.resolve()) };
  let answer: Mine = { status: "waiting", muted: false, providerId: null };
  let tick: () => void = () => undefined;
  const onAir = vi.fn();
  const leave = vi.fn();
  const call = createCall({
    microphone: () => Promise.resolve(track as unknown as MediaStreamTrack),
    ask: () => Promise.resolve({ id: "i", key: "k", pollSeconds: 3, renewBeforeSeconds: 30 }),
    mine: () => Promise.resolve(answer),
    join: () => Promise.resolve({ providerId: answer.providerId ?? "a", clientKind: "x", endpoint: null, token: answer.providerId ?? "a", roomRef: "r", expiresAtUtcMs: 10_000_000 }),
    leave,
    loadPublisher: () => Promise.resolve(publisher),
    onAir,
    now: () => 0,
    setTimer: (work) => {
      tick = work;
      return () => {
        tick = () => undefined;
      };
    },
    ...over,
  });
  const next = async (found: Mine) => {
    answer = found;
    tick();
    await flush();
  };
  return { call, track, copies, publisher, onAir, leave, next };
}

describe("a caller's call", () => {
  it("waits, goes on air, follows a mute and a change of voice service, and lets the microphone go at the end", async () => {
    const t = setup();
    await t.call.start("Mina");
    expect(t.call.state()).toEqual({ step: "waiting" });
    await t.next({ status: "air", muted: false, providerId: "a" });
    expect(t.call.state()).toEqual({ step: "air", muted: false, connected: true });
    expect(t.onAir).toHaveBeenLastCalledWith(true);
    await t.next({ status: "air", muted: true, providerId: "a" });
    expect(t.track.enabled).toBe(false);
    expect(t.publisher.connect).toHaveBeenCalledTimes(1);
    await t.next({ status: "air", muted: false, providerId: "b" });
    expect(t.publisher.connect).toHaveBeenCalledTimes(2);
    await t.next({ status: "ended", muted: false, providerId: null });
    expect(t.call.state()).toEqual({ step: "over" });
    expect(t.track.stop).toHaveBeenCalled();
    expect(t.publisher.disconnect).toHaveBeenCalledTimes(2);
    expect(t.onAir).toHaveBeenLastCalledWith(false);
  });

  it("sends nothing while muted and joins again once unmuted, keeping the microphone", async () => {
    const t = setup();
    await t.call.start("Mina");
    await t.next({ status: "air", muted: false, providerId: "a" });
    await t.next({ status: "air", muted: true, providerId: "a" });
    expect(t.copies.map((copy) => copy.enabled)).toEqual([false]);
    await t.next({ status: "air", muted: false, providerId: "a", rejoin: true });
    expect(t.publisher.connect).toHaveBeenCalledTimes(2);
    expect(t.copies.map((copy) => copy.enabled)).toEqual([false, true]);
    expect(t.copies[0]?.stop).toHaveBeenCalled();
    expect(t.track.stop).not.toHaveBeenCalled();
    expect(t.call.state()).toEqual({ step: "air", muted: false, connected: true });
  });

  it("joins again when told to, even if it never saw the mute", async () => {
    const t = setup();
    await t.call.start("Mina");
    await t.next({ status: "air", muted: false, providerId: "a" });
    await t.next({ status: "air", muted: false, providerId: "a" });
    expect(t.publisher.connect).toHaveBeenCalledTimes(1);
    await t.next({ status: "air", muted: false, providerId: "a", rejoin: true });
    expect(t.publisher.connect).toHaveBeenCalledTimes(2);
    expect(t.call.state()).toEqual({ step: "air", muted: false, connected: true });
  });

  it("waits longer after each failed connection", async () => {
    const t = setup();
    t.publisher.connect.mockImplementation(() => Promise.reject(new Error("no")));
    await t.call.start("Mina");
    const air = { status: "air", muted: false, providerId: "a" } as const;
    const tries: number[] = [];
    for (let look = 1; look <= 6; look += 1) {
      await t.next(air);
      tries.push(t.publisher.connect.mock.calls.length);
    }
    expect(tries).toEqual([1, 1, 2, 2, 2, 3]);
    expect(t.call.state()).toEqual({ step: "air", muted: false, connected: false });
  });

  it("does not join the queue without a microphone, and tells the server when the caller leaves", async () => {
    const ask = vi.fn(() => Promise.resolve(null));
    const none = setup({ microphone: () => Promise.reject(new Error("no")), ask });
    await none.call.start("Mina");
    expect(none.call.state()).toEqual({ step: "idle", trouble: "mic" });
    expect(ask).not.toHaveBeenCalled();
    const t = setup();
    await t.call.start("Mina");
    t.call.hangUp();
    expect(t.leave).toHaveBeenCalledWith({ id: "i", key: "k", pollSeconds: 3, renewBeforeSeconds: 30 });
    expect(t.track.stop).toHaveBeenCalled();
  });
});
