import { describe, expect, it, vi } from "vitest";
import { createLiveKitDriver, type LiveKitModuleLike } from "../../app/features/voice-listener/model/drivers/livekit";

function fakeLib(opts: { failConnect?: boolean; blocked?: boolean } = {}) {
  const handlers = new Map<string, (...a: never[]) => void>();
  const room = {
    on: (e: string, h: (...a: never[]) => void) => void handlers.set(e, h),
    connect: vi.fn(async () => {
      if (opts.failConnect) throw new Error("no");
    }),
    disconnect: vi.fn(async () => undefined),
    canPlaybackAudio: !opts.blocked,
    startAudio: vi.fn(async () => undefined),
  };
  const lib: LiveKitModuleLike = {
    Room: function () {
      return room;
    } as unknown as LiveKitModuleLike["Room"],
    RoomEvent: { TrackSubscribed: "sub", TrackUnsubscribed: "unsub", Disconnected: "disc", AudioPlaybackStatusChanged: "audio" },
    Track: { Kind: { Audio: "audio" } },
  };
  return { lib, room, handlers };
}
const join = { providerId: "livekit", clientKind: "livekit", endpoint: "wss://x.example", token: "t", expiresAtUtcMs: 1, roomRef: "r" };

describe("LiveKit listener driver", () => {
  it("connects with the endpoint and token and plays audio tracks only", async () => {
    const { lib, room, handlers } = fakeLib();
    const appended: unknown[] = [];
    const driver = createLiveKitDriver(lib, { append: (e) => void appended.push(e) });
    await driver.connect(join, () => undefined);
    expect(room.connect).toHaveBeenCalledWith("wss://x.example", "t");
    const element = { remove: vi.fn() };
    (handlers.get("sub") as (t: unknown) => void)({ kind: "video", attach: () => element });
    expect(appended).toHaveLength(0);
    (handlers.get("sub") as (t: unknown) => void)({ kind: "audio", attach: () => element });
    expect(appended).toEqual([element]);
    await driver.disconnect();
    expect(element.remove).toHaveBeenCalled();
    expect(room.disconnect).toHaveBeenCalled();
  });
  it("reports a drop it did not ask for, not one it did", async () => {
    const { lib, handlers } = fakeLib();
    const closed = vi.fn();
    const driver = createLiveKitDriver(lib, { append: () => undefined });
    await driver.connect(join, closed);
    (handlers.get("disc") as () => void)();
    expect(closed).toHaveBeenCalledTimes(1);
    await driver.connect(join, closed);
    await driver.disconnect();
    (handlers.get("disc") as () => void)();
    expect(closed).toHaveBeenCalledTimes(1);
  });
  it("rejects with no endpoint, and when the connection fails", async () => {
    const driver = createLiveKitDriver(fakeLib().lib, { append: () => undefined });
    await expect(driver.connect({ ...join, endpoint: null }, () => undefined)).rejects.toThrow();
    const bad = createLiveKitDriver(fakeLib({ failConnect: true }).lib, { append: () => undefined });
    await expect(bad.connect(join, () => undefined)).rejects.toThrow();
    await bad.disconnect();
  });
  it("a failed connect closes the half-open room", async () => {
    const { lib, room } = fakeLib({ failConnect: true });
    const driver = createLiveKitDriver(lib, { append: () => undefined });
    await expect(driver.connect(join, () => undefined)).rejects.toThrow();
    expect(room.disconnect).toHaveBeenCalled();
  });
  it("blocked audio is reported and resumed from a tap", async () => {
    const { lib, room } = fakeLib({ blocked: true });
    const driver = createLiveKitDriver(lib, { append: () => undefined });
    await driver.connect(join, () => undefined);
    expect(driver.isAudioBlocked?.()).toBe(true);
    await driver.resumeAudio?.();
    expect(room.startAudio).toHaveBeenCalled();
  });
  it("applies the volume to new and existing audio, and removes an unsubscribed track", async () => {
    const { lib, handlers } = fakeLib();
    const driver = createLiveKitDriver(lib, { append: () => undefined });
    await driver.connect(join, () => undefined);
    const element = { remove: vi.fn(), volume: 1 };
    const track = { kind: "audio", attach: () => element, detach: vi.fn() };
    (handlers.get("sub") as (t: unknown) => void)(track);
    driver.setVolume?.(0.4);
    expect(element.volume).toBe(0.4);
    (handlers.get("unsub") as (t: unknown) => void)(track);
    expect(element.remove).toHaveBeenCalled();
    expect(track.detach).toHaveBeenCalled();
  });
  it("a second connect closes the first room without reporting a drop", async () => {
    const lib = fakeLib().lib;
    const rooms: { disconnect: ReturnType<typeof vi.fn> }[] = [];
    const R = lib.Room;
    lib.Room = function () {
      const r = new (R as unknown as new () => { disconnect: ReturnType<typeof vi.fn> })();
      rooms.push(r);
      return r;
    } as unknown as typeof lib.Room;
    const closed = vi.fn();
    const driver = createLiveKitDriver(lib, { append: () => undefined });
    await driver.connect(join, closed);
    await driver.connect(join, closed);
    expect(closed).not.toHaveBeenCalled();
    expect(rooms.length).toBe(2);
  });
  it("disconnect twice is safe", async () => {
    const driver = createLiveKitDriver(fakeLib().lib, { append: () => undefined });
    await driver.disconnect();
    await driver.disconnect();
  });
});
