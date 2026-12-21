import { describe, expect, it, vi } from "vitest";
import {
  createRealtimeKitDriver,
  type RealtimeKitModuleLike,
  type RealtimeKitParticipantLike,
} from "../../app/features/voice-listener/model/drivers/realtimekit";

class FakeStream {
  constructor(public tracks: unknown[]) {}
}
(globalThis as unknown as { MediaStream: unknown }).MediaStream = FakeStream;

function fake(opts: { failJoin?: boolean; waitlisted?: boolean } = {}) {
  const handlers = new Map<string, (...args: never[]) => void>();
  let people: RealtimeKitParticipantLike[] = [];
  const map = (name: string) => ({
    toArray: () => people,
    on: (e: string, h: () => void) => void handlers.set(`${name}:${e}`, h),
  });
  const meeting = {
    join: vi.fn(async () => {
      if (opts.failJoin) throw new Error("no");
    }),
    leave: vi.fn(async () => undefined),
    self: {
      roomState: opts.waitlisted ? "waitlisted" : "joined",
      on: (e: string, h: (p: never) => void) => void handlers.set(`self:${e}`, h),
    },
    participants: { joined: map("joined"), audioSubscribed: map("audio") },
  };
  const init = vi.fn(async (options: Record<string, unknown>) => {
    void options;
    return meeting;
  });
  const elements: { volume: number; remove: ReturnType<typeof vi.fn> }[] = [];
  const makeElement = () => {
    const el = { autoplay: false, volume: 1, srcObject: null as unknown, remove: vi.fn(), play: async () => undefined };
    elements.push(el);
    return el as unknown as HTMLMediaElement;
  };
  const lib: RealtimeKitModuleLike = { init };
  const driver = createRealtimeKitDriver(lib, { append: () => undefined }, makeElement);
  const speak = (ids: string[]) => {
    people = ids.map((id) => ({ audioEnabled: true, audioTrack: { id, kind: "audio" } as MediaStreamTrack }));
    (handlers.get("audio:participantJoined"))?.();
  };
  const left = (state: string) => (handlers.get("self:roomLeft") as unknown as (p: { state: string }) => void)({ state });
  return { driver, meeting, init, elements, speak, left };
}
const join = { providerId: "cloudflare", clientKind: "cloudflare-realtimekit", endpoint: null, token: "tok", expiresAtUtcMs: 1, roomRef: "m1" };

describe("RealtimeKit listener driver", () => {
  it("joins with no mic or camera and with the library's log upload off", async () => {
    const f = fake();
    await f.driver.connect(join, () => undefined);
    expect(f.init).toHaveBeenCalledWith({
      authToken: "tok",
      defaults: { audio: false, video: false },
      modules: { tracing: false, devTools: { logs: false, logLevel: "off" } },
    });
  });
  it("plays each speaking participant once and removes a track that stops", async () => {
    const f = fake();
    await f.driver.connect(join, () => undefined);
    f.speak(["a"]);
    f.speak(["a"]);
    expect(f.elements).toHaveLength(1);
    f.driver.setVolume?.(0.25);
    expect(f.elements[0]?.volume).toBe(0.25);
    f.speak([]);
    expect(f.elements[0]?.remove).toHaveBeenCalled();
  });
  it("reports a real drop once, not the library's own reconnect nor our own leave", async () => {
    const f = fake();
    const closed = vi.fn();
    await f.driver.connect(join, closed);
    f.left("disconnected");
    expect(closed).not.toHaveBeenCalled();
    f.left("failed");
    f.left("ended");
    expect(closed).toHaveBeenCalledTimes(1);
    await f.driver.disconnect();
    f.left("left");
    expect(closed).toHaveBeenCalledTimes(1);
  });
  it("leaves and rejects when joining fails or lands in a waiting room", async () => {
    for (const opts of [{ failJoin: true }, { waitlisted: true }]) {
      const f = fake(opts);
      await expect(f.driver.connect(join, () => undefined)).rejects.toThrow();
      expect(f.meeting.leave).toHaveBeenCalled();
      await f.driver.disconnect();
    }
  });
  it("rejects when the room ends during the join, without also reporting a drop", async () => {
    const f = fake();
    const closed = vi.fn();
    f.meeting.join.mockImplementationOnce(async () => f.left("kicked"));
    await expect(f.driver.connect(join, closed)).rejects.toThrow();
    expect(closed).not.toHaveBeenCalled();
    expect(f.meeting.leave).toHaveBeenCalled();
  });
  it("leaves the room when it was told to leave while joining", async () => {
    const f = fake();
    f.meeting.join.mockImplementationOnce(async () => void (await f.driver.disconnect()));
    await f.driver.connect(join, () => undefined);
    expect(f.meeting.leave).toHaveBeenCalledTimes(2);
  });
  it("never joins when it was told to leave while the library was still starting", async () => {
    const f = fake();
    const started = f.driver.connect(join, () => undefined);
    await f.driver.disconnect();
    await started;
    expect(f.meeting.join).not.toHaveBeenCalled();
  });
});
