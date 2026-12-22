import { describe, expect, it } from "vitest";
import { applyServerCommand } from "../../core/studio/snapshot";
import { createStudioSnapshot, STUDIO_PROTOCOL_VERSION, type StudioCommand, type StudioSnapshot } from "../../core";

type Body = Pick<StudioCommand, "type" | "payload">;
const HOLD = 8_000;
const apply = (state: StudioSnapshot, at: number, body: Body) =>
  applyServerCommand(state, { version: STUDIO_PROTOCOL_VERSION, channelId: "default", sessionId: "s", seq: state.seq + 1, sentAtUtcMs: at, actorId: "dj", ...body } as StudioCommand, { holdMs: HOLD, loadedMs: 60_000 });

const play: Body = { type: "deck.play", payload: { deckId: "A", positionMs: 0 } };
const pause: Body = { type: "deck.pause", payload: { deckId: "A", positionMs: 1 } };
const playing = apply(apply(createStudioSnapshot(), 1_000, { type: "deck.load", payload: { deckId: "A", trackId: "a" } }), 2_000, play);

describe("the time listeners have had the desk", () => {
  it("starts when a deck can be heard", () => {
    expect(playing.deskSinceUtcMs).toBe(2_000);
    expect(playing.deskQuietAtUtcMs).toBeUndefined();
  });

  it("goes on through a silence shorter than the dead-air time", () => {
    const paused = apply(playing, 10_000, pause);
    expect(paused.deskQuietAtUtcMs).toBe(10_000);
    const again = apply(paused, 18_000, play);
    expect(again.deskSinceUtcMs).toBe(2_000);
    expect(again.deskQuietAtUtcMs).toBeUndefined();
  });

  it("starts over after a longer one", () => {
    expect(apply(apply(playing, 10_000, pause), 18_001, play).deskSinceUtcMs).toBe(18_001);
  });

  it("takes a track that ran out as silent from its end, whatever is pressed afterwards", () => {
    // Loaded at 1 s, playing from 2 s: over at 62 s.
    const pressed = apply(playing, 80_000, { type: "deck.pfl", payload: { deckId: "A", enabled: true } });
    expect(pressed.deskQuietAtUtcMs).toBe(62_000);
    const next = apply(apply(pressed, 90_000, { type: "deck.load", payload: { deckId: "A", trackId: "b" } }), 91_000, play);
    expect(next.deskSinceUtcMs).toBe(91_000);
  });

  it("starts over when the next track is played long after the last one ran out", () => {
    expect(apply(playing, 100_000, play).deskSinceUtcMs).toBe(100_000);
  });
});
