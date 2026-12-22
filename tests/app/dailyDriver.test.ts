import { describe, expect, it, vi } from "vitest";
import { createDailyDriver, type DailyModuleLike } from "../../app/features/voice-listener/model/drivers/daily";

class FakeStream {
  constructor(public tracks: unknown[]) {}
}
(globalThis as unknown as { MediaStream: unknown }).MediaStream = FakeStream;

function fake(opts: { failJoin?: boolean } = {}) {
  const handlers = new Map<string, (e: never) => void>();
  const call = {
    on: (e: string, h: (e: never) => void) => void handlers.set(e, h),
    join: vi.fn(async () => {
      if (opts.failJoin) throw new Error("no");
    }),
    leave: vi.fn(async () => undefined),
    destroy: vi.fn(async () => undefined),
  };
  const created: Record<string, unknown>[] = [];
  const lib: DailyModuleLike = { createCallObject: (o) => (created.push(o), call) };
  return { lib, call, handlers, created };
}
const join = { providerId: "daily", clientKind: "daily", endpoint: null, token: "tok", expiresAtUtcMs: 1, roomRef: "https://d.daily.co/room" };
const element = () => ({ autoplay: false, srcObject: null as unknown, remove: vi.fn() }) as unknown as HTMLMediaElement;

describe("Daily listener driver", () => {
  it("joins the room by its address and token with no mic or camera, and plays audio tracks only", async () => {
    const f = fake();
    const appended: unknown[] = [];
    const driver = createDailyDriver(f.lib, { append: (e) => void appended.push(e) }, element);
    await driver.connect(join, () => undefined);
    expect(f.created[0]).toMatchObject({ audioSource: false, videoSource: false });
    expect(f.call.join).toHaveBeenCalledWith({ url: "https://d.daily.co/room", token: "tok", startAudioOff: true, startVideoOff: true });
    (f.handlers.get("track-started") as (e: unknown) => void)({ track: { kind: "video", id: "v" } });
    expect(appended).toHaveLength(0);
    (f.handlers.get("track-started") as (e: unknown) => void)({ track: { kind: "audio", id: "a" } });
    expect(appended).toHaveLength(1);
    (f.handlers.get("track-stopped") as (e: unknown) => void)({ track: { kind: "audio", id: "a" } });
    expect((appended[0] as { remove: () => void }).remove).toHaveBeenCalled();
    await driver.disconnect();
    expect(f.call.leave).toHaveBeenCalled();
    expect(f.call.destroy).toHaveBeenCalled();
  });
  it("reports a drop it did not ask for, once, and not one it asked for", async () => {
    const f = fake();
    const closed = vi.fn();
    const driver = createDailyDriver(f.lib, { append: () => undefined }, element);
    await driver.connect(join, closed);
    (f.handlers.get("left-meeting") as () => void)();
    (f.handlers.get("error") as () => void)();
    expect(closed).toHaveBeenCalledTimes(2);
    closed.mockClear();
    await driver.disconnect();
    (f.handlers.get("left-meeting") as () => void)();
    expect(closed).not.toHaveBeenCalled();
  });
  it("cleans up and rejects when joining fails; disconnect is safe twice", async () => {
    const f = fake({ failJoin: true });
    const driver = createDailyDriver(f.lib, { append: () => undefined }, element);
    await expect(driver.connect(join, () => undefined)).rejects.toThrow();
    expect(f.call.destroy).toHaveBeenCalled();
    await driver.disconnect();
    await driver.disconnect();
  });
  it("reports blocked audio, resumes it, and applies the volume", async () => {
    const f = fake();
    const driver = createDailyDriver(f.lib, { append: () => undefined }, element);
    await driver.connect(join, () => undefined);
    let allow = false;
    const el = { autoplay: false, srcObject: null as unknown, volume: 1, remove: vi.fn(), play: vi.fn(() => (allow ? Promise.resolve() : Promise.reject(new Error("blocked")))) };
    const d2 = createDailyDriver(f.lib, { append: () => undefined }, () => el as unknown as HTMLMediaElement);
    await d2.connect(join, () => undefined);
    (f.handlers.get("track-started") as (e: unknown) => void)({ track: { kind: "audio", id: "a" } });
    await Promise.resolve();
    await Promise.resolve();
    expect(d2.isAudioBlocked?.()).toBe(true);
    d2.setVolume?.(0.3);
    expect(el.volume).toBe(0.3);
    allow = true;
    await d2.resumeAudio?.();
    expect(d2.isAudioBlocked?.()).toBe(false);
  });

  it("fails a join whose call ended while joining", async () => {
    const f = fake();
    f.call.join.mockImplementation(async () => (f.handlers.get("error") as () => void)());
    const driver = createDailyDriver(f.lib, { append: () => undefined }, element);
    await expect(driver.connect(join, () => undefined)).rejects.toThrow("ended");
    expect(f.call.destroy).toHaveBeenCalled();
  });
});
