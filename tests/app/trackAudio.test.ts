import { describe, expect, it, vi } from "vitest";
import { createTrackAudio } from "../../app/entities/voice/trackAudio";

class FakeStream {
  constructor(public tracks: unknown[]) {}
}
(globalThis as unknown as { MediaStream: unknown }).MediaStream = FakeStream;

describe("track audio", () => {
  it("is not blocked any more once the blocked speaker has left", async () => {
    const element = { autoplay: false, volume: 1, srcObject: null as unknown, remove: vi.fn(), play: () => Promise.reject(new Error("blocked")) };
    const audio = createTrackAudio({ append: () => undefined }, () => element as unknown as HTMLMediaElement);
    audio.add({ id: "a" } as MediaStreamTrack);
    await vi.waitFor(() => expect(audio.isBlocked()).toBe(true));
    audio.remove("a");
    expect(audio.isBlocked()).toBe(false);
  });

  it("says who it is playing and when they have gone, however they go", () => {
    const element = () => ({ autoplay: false, volume: 1, srcObject: null as unknown, remove: vi.fn(), play: () => Promise.resolve() }) as unknown as HTMLMediaElement;
    const gone: string[] = [];
    const audio = createTrackAudio({ append: () => undefined, heard: (track) => () => void gone.push(track.id) }, element);
    audio.add({ id: "a" } as MediaStreamTrack);
    audio.add({ id: "b" } as MediaStreamTrack);
    audio.remove("a");
    audio.clear();
    expect(gone).toEqual(["a", "b"]);
  });
});
