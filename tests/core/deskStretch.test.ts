import { describe, expect, it } from "vitest";
import { applyStudioCommand, createStudioSnapshot, STUDIO_PROTOCOL_VERSION, type StudioCommand, type StudioSnapshot } from "../../core";

type Body = Pick<StudioCommand, "type" | "payload">;
const HOLD = 8_000;
const apply = (state: StudioSnapshot, at: number, body: Body) =>
  applyStudioCommand(state, { version: STUDIO_PROTOCOL_VERSION, channelId: "default", sessionId: "s", seq: state.seq + 1, sentAtUtcMs: at, actorId: "dj", ...body } as StudioCommand, HOLD);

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
});
