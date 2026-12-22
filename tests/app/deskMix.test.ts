import { describe, expect, it } from "vitest";
import { createDeskMix, type DeskState, type DeskTracks } from "../../app/entities/desk/deskMix";
import { createStudioSnapshot } from "../../core/studio/snapshot";

const tracks: DeskTracks = { a: { url: "https://cdn.test/a", title: "A", artist: "", durationMs: 60_000, gainDb: 0 } };

/** A file element that "plays" at once, with as much data as `readyState` says. */
function build(readyState: number, error: object | null = null) {
  const node = () => ({ type: "", frequency: { value: 0 }, gain: { value: 0 }, connect: (next: unknown) => next });
  const context = { createBiquadFilter: node, createGain: node, createMediaElementSource: () => node(), destination: {} } as unknown as AudioContext;
  const element = () => ({ paused: true, currentTime: 0, readyState, error, crossOrigin: "", preload: "", src: "", pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); }, removeAttribute() {} });
  return createDeskMix({ context, driftMs: () => 400, makeElement: () => element() as unknown as HTMLAudioElement });
}

const playing = (position: number): DeskState => {
  const snap = createStudioSnapshot();
  return { decks: { ...snap.decks, A: { ...snap.decks.A, trackId: "a", playing: true, positionAtUtcMs: 0 } }, crossfader: { position, curve: "equal_power" } };
};

describe("the desk mix", () => {
  it("counts a deck as sound only when its file has something to play", () => {
    expect(build(4).update(playing(0), tracks, 1_000, 1)).toBe(true);
    expect(build(0).update(playing(0), tracks, 1_000, 1)).toBe(false);
    expect(build(4, {}).update(playing(0), tracks, 1_000, 1)).toBe(false);
  });

  it("does not count a deck the crossfader has fully away, unless it is cued in the headphones", () => {
    expect(build(4).update(playing(1), tracks, 1_000, 1)).toBe(false);
    const cued = playing(1);
    expect(build(4).update({ ...cued, decks: { ...cued.decks, A: { ...cued.decks.A, pfl: true } } }, tracks, 1_000, 1, true)).toBe(true);
  });
});
