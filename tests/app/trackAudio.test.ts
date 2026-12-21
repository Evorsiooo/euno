import { describe, expect, it, vi } from "vitest";
import { createTrackAudio } from "../../app/features/voice-listener/model/drivers/trackAudio";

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
});
