import { describe, expect, it, vi } from "vitest";
import { createLiveKitDriver, type LiveKitModuleLike } from "../../app/features/voice-listener/model/drivers/livekit";

function fakeLib(opts: { failConnect?: boolean } = {}) {
  const handlers = new Map<string, (...a: never[]) => void>();
  const room = {
    on: (e: string, h: (...a: never[]) => void) => void handlers.set(e, h),
    connect: vi.fn(async () => {
      if (opts.failConnect) throw new Error("no");
    }),
    disconnect: vi.fn(async () => undefined),
  };
  const lib: LiveKitModuleLike = {
    Room: function () {
      return room;
    } as unknown as LiveKitModuleLike["Room"],
    RoomEvent: { TrackSubscribed: "sub", TrackUnsubscribed: "unsub", Disconnected: "disc" },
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
  it("disconnect twice is safe", async () => {
    const driver = createLiveKitDriver(fakeLib().lib, { append: () => undefined });
    await driver.disconnect();
    await driver.disconnect();
  });
});
