import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioSnapshot, type StudioSnapshot } from "../../core/studio/snapshot";
import type { StudioCommand } from "../../core/studio/protocolTypes";
import type { DeskMix, DeskState, DeskTrack } from "../../app/entities/desk/deskMix";
import { SCREEN_TIMING_SEEDS } from "../../core";
import { createDeskFollower } from "../../app/features/player/model/deskFollow";

const T0 = 1_000_000;
const track: DeskTrack = { url: "https://cdn.test/a", title: "A song", artist: "Someone", durationMs: 60_000, gainDb: 0 };

function build() {
  const seen: DeskState[] = [];
  const mix = {
    update: (state: DeskState, _tracks: unknown, now: number) => {
      seen.push(state);
      const a = state.decks.A;
      return a.playing && now >= a.positionAtUtcMs;
    },
    stop: vi.fn(),
    positionMs: () => 0,
  } as unknown as DeskMix;
  const holds: boolean[] = [];
  const titles: (string | null)[] = [];
  const follower = createDeskFollower({ mix, now: () => Date.now(), level: () => 1, hold: (on) => holds.push(on), onTrack: (t) => titles.push(t?.title ?? null) });
  return { follower, holds, titles, last: () => seen.at(-1) };
}

const deck = (over: Partial<StudioSnapshot["decks"]["A"]>): StudioSnapshot => {
  const snap = createStudioSnapshot();
  return { ...snap, live: true, decks: { ...snap.decks, A: { ...snap.decks.A, trackId: "a", ...over } } };
};

const answer = (seq: number, snapshot: StudioSnapshot, commands: readonly StudioCommand[] = []) => ({
  status: "ok", live: true, sessionId: "s", lastSeq: seq, snapshot, commands, deskTracks: { a: track }, deskHoldMs: 5_000,
});

const command = (seq: number, type: string, payload: unknown, at: number) =>
  ({ version: 1, channelId: "c", sessionId: "s", seq, sentAtUtcMs: at - 8_000, applyAtUtcMs: at, actorId: "host", type, payload }) as unknown as StudioCommand;

beforeEach(() => vi.useFakeTimers({ now: T0 }));
afterEach(() => vi.useRealTimers());

describe("following the DJ's decks", () => {
  it("applies each change at its time, not when it is heard of", () => {
    const t = build();
    t.follower.heard(answer(2, deck({})));
    expect(t.holds).toEqual([]);
    const paused = deck({ playing: false, positionMs: 4_000 });
    t.follower.heard(answer(4, paused, [command(3, "deck.play", { deckId: "A", positionMs: 0 }, T0 + 2_000), command(4, "deck.pause", { deckId: "A", positionMs: 4_000 }, T0 + 6_000)]));
    // The server's picture already says paused; the listener has not got there yet.
    expect(t.last()?.decks.A.playing).toBe(false);
    vi.advanceTimersByTime(2_000 + SCREEN_TIMING_SEEDS.deskFollowLookMs);
    expect(t.last()?.decks.A.playing).toBe(true);
    expect(t.holds).toEqual([true]);
    expect(t.titles).toEqual(["A song"]);
    vi.advanceTimersByTime(4_000);
    expect(t.last()?.decks.A.playing).toBe(false);
  });

  it("gives the station back after the admin's time of silence at the desk, and at once when the show ends", () => {
    const t = build();
    t.follower.heard(answer(2, deck({ playing: true, positionAtUtcMs: T0 })));
    expect(t.holds).toEqual([true]);
    t.follower.heard(answer(3, deck({ playing: false, positionMs: 1_000 })));
    vi.advanceTimersByTime(4_000);
    expect(t.holds).toEqual([true]);
    vi.advanceTimersByTime(2_000);
    expect(t.holds).toEqual([true, false]);
    t.follower.heard(answer(4, deck({ playing: true, positionAtUtcMs: Date.now() })));
    t.follower.heard({ status: "ok", live: false, sessionId: "s", lastSeq: 5 });
    expect(t.holds).toEqual([true, false, true, false]);
  });

  it("takes the server's picture again when commands were missed", () => {
    const t = build();
    t.follower.heard(answer(2, deck({ playing: true, positionAtUtcMs: T0 })));
    t.follower.heard(answer(30, deck({ trackId: "b" }), [command(29, "deck.gain", { deckId: "A", gainDb: -3 }, T0 + 60_000), command(30, "deck.gain", { deckId: "A", gainDb: -4 }, T0 + 60_000)]));
    expect(t.last()?.decks.A.trackId).toBe("b");
  });

  it("ignores an older stored answer, and does nothing for a show without tracks", () => {
    const t = build();
    t.follower.heard({ status: "ok", live: true, sessionId: "s", lastSeq: 1, snapshot: createStudioSnapshot(), commands: [] });
    expect(t.last()).toBeUndefined();
    t.follower.heard(answer(5, deck({ playing: true, positionAtUtcMs: T0 })));
    t.follower.heard(answer(3, deck({ playing: false })));
    vi.advanceTimersByTime(SCREEN_TIMING_SEEDS.deskFollowLookMs);
    expect(t.last()?.decks.A.playing).toBe(true);
  });
});
