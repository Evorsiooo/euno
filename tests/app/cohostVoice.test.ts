import { describe, expect, it, vi } from "vitest";
import { cohostApi } from "../../app/features/studio/model/cohostApi";
import { createDailyPublisher } from "../../app/features/studio/model/publish/daily";
import type { VoiceJoin } from "../../app/entities/voice/join";

const removed = vi.fn();
const element = () => ({ autoplay: false, volume: 1, srcObject: null as unknown, play: () => Promise.resolve(), remove: removed }) as unknown as HTMLMediaElement;
const join: VoiceJoin = { providerId: "daily", clientKind: "daily", endpoint: null, token: "t", expiresAtUtcMs: 1, roomRef: "room" };

describe("a DJ's publisher hears the others", () => {
  it("plays another person's voice, never its own, and stops on leaving", async () => {
    vi.stubGlobal("MediaStream", class {});
    const handlers = new Map<string, (event: unknown) => void>();
    const played: HTMLMediaElement[] = [];
    const call = { on: (name: string, handler: (event: never) => void) => void handlers.set(name, handler as (event: unknown) => void), join: () => Promise.resolve(), leave: () => Promise.resolve(), destroy: () => undefined };
    const publisher = createDailyPublisher({ createCallObject: () => call }, { append: (made) => void played.push(made) }, element);
    await publisher.connect(join, {} as MediaStreamTrack, () => undefined);
    handlers.get("track-started")?.({ track: { id: "mine", kind: "audio" }, participant: { local: true } });
    handlers.get("track-started")?.({ track: { id: "theirs", kind: "audio" }, participant: { local: false } });
    expect(played).toHaveLength(1);
    await publisher.disconnect();
    expect(removed).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("the co-host's voice calls", () => {
  const answering = (body: unknown) => () => Promise.resolve({ status: 200, body });

  it("reads a join and where the voice is", async () => {
    const ends: string[] = [];
    const api = cohostApi("main", (why) => ends.push(why), answering({ status: "joined", join, in: true, activeProviderId: "daily" }));
    expect(await api.join(1_000)).toEqual({ join, backup: null });
    expect(await api.state(1_000)).toEqual({ activeProviderId: "daily", plan: "stay", listenersPaused: false });
    expect(ends).toEqual([]);
  });

  it("says when they were taken out or not let in, and not when a request fails", async () => {
    const ends: string[] = [];
    const api = cohostApi("main", (why) => ends.push(why), answering({ status: "refused", in: false }));
    expect(await api.join(1_000)).toBeNull();
    expect(await api.state(1_000)).toBeNull();
    const failing = cohostApi("main", (why) => ends.push(why), () => Promise.reject(new Error("offline")));
    await failing.state(1_000);
    expect(ends).toEqual(["refused", "gone"]);
  });
});
