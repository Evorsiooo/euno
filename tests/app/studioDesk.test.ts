import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDesk, SEND_EVERY_MS } from "../../app/features/studio/model/desk";
import type { CommandBody } from "../../app/features/studio/model/api";

const track = { url: "https://cdn.test/a", title: "A song", artist: "", durationMs: 60_000, gainDb: 0 };

function build() {
  const sent: CommandBody[] = [];
  const holds: number[] = [];
  const desk = createDesk({ send: (c) => (sent.push(c), Promise.resolve(true)), mix: () => null, delayMs: () => 8_000, holdVoice: (ms) => holds.push(ms) });
  return { desk, sent, holds };
}

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

describe("the DJ's desk", () => {
  it("holds the voice back while the desk is open, and stops the decks when it closes", () => {
    const t = build();
    t.desk.setOn(true);
    t.desk.load("A", "a", track, 2_000);
    t.desk.toggle("A");
    vi.advanceTimersByTime(3_000);
    expect(t.desk.view().positions.A).toBe(5_000);
    t.desk.setOn(false);
    expect(t.sent.map((c) => c.type)).toEqual(["deck.load", "deck.play", "deck.pause"]);
    expect(t.sent.at(-1)?.payload).toEqual({ deckId: "A", positionMs: 5_000 });
    expect(t.holds).toEqual([8_000, 0]);
  });

  it("sends a moving fader a few times a second, newest value, and before the next press", () => {
    const t = build();
    for (const to of [0.1, 0.2, 0.3]) t.desk.crossfade(to);
    expect(t.desk.view().state.crossfader.position).toBe(0.3);
    expect(t.sent).toEqual([]);
    vi.advanceTimersByTime(SEND_EVERY_MS);
    expect(t.sent).toEqual([{ type: "crossfader.set", payload: { position: 0.3, curve: "equal_power" } }]);
    t.desk.fade("A", "low", -6);
    t.desk.load("A", "a", track, 0);
    expect(t.sent.slice(1).map((c) => c.type)).toEqual(["deck.eq", "deck.load"]);
  });

  it("ends only after listeners have had the last of the desk", async () => {
    const t = build();
    t.desk.setOn(true);
    t.desk.load("A", "a", track, 0);
    t.desk.toggle("A");
    let done = false;
    const waiting = t.desk.windDown().then((go) => (done = go));
    expect(t.sent.at(-1)?.type).toBe("deck.pause");
    await vi.advanceTimersByTimeAsync(7_900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await waiting;
    expect(done).toBe(true);
  });

  it("marks a hot cue without telling listeners, jumps to it as one move, and clears it", () => {
    const t = build();
    t.desk.hotCue("A", 0);
    expect(t.desk.view().hot).toEqual({});
    t.desk.load("A", "a", track, 2_000);
    t.desk.hotCue("A", 0);
    expect(t.desk.view().hot.a).toEqual([2_000, null, null, null]);
    expect(t.sent.map((c) => c.type)).toEqual(["deck.load"]);
    t.desk.jump("A", 9_000);
    t.desk.hotCue("A", 0);
    expect(t.sent.slice(1).map((c) => c.payload)).toEqual([{ deckId: "A", positionMs: 9_000 }, { deckId: "A", positionMs: 2_000 }]);
    t.desk.clearHotCue("A", 0);
    expect(t.desk.view().hot.a).toEqual([null, null, null, null]);
  });

  it("keeps marks and tempo across a reload of the show, and forgets them when it ends", () => {
    let kept: unknown = null;
    const make = () => createDesk({ send: () => Promise.resolve(true), mix: () => null, delayMs: () => 0, holdVoice: () => undefined, store: { read: () => kept as never, write: (next) => (kept = next) } });
    const first = make();
    first.load("A", "a", { ...track, bpm: 120 }, 2_000);
    first.hotCue("A", 1);
    const again = make();
    again.restore(first.view().state, { a: track });
    expect(again.view().hot.a).toEqual([null, 2_000, null, null]);
    expect(again.view().tracks.a?.bpm).toBe(120);
    again.reset();
    expect(kept).toBeNull();
  });

  it("keeps the headphone cue to this browser, and puts a restored desk back at the DJ's time", () => {
    const t = build();
    t.desk.cueDeck("B");
    expect(t.sent).toEqual([]);
    expect(t.desk.view().state.decks.B.pfl).toBe(true);
    const state = t.desk.view().state;
    t.desk.restore({ ...state, decks: { ...state.decks, A: { ...state.decks.A, trackId: "a", playing: true, positionMs: 0, positionAtUtcMs: Date.now() + 8_000 } } }, { a: track });
    vi.advanceTimersByTime(400);
    expect(t.desk.view().positions.A).toBe(400);
    t.desk.reset();
    expect(t.desk.view().on).toBe(false);
    expect(t.holds.at(-1)).toBe(0);
  });
});
