import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showFrom, type ReplayShow } from "../../app/features/replays/model/replayData";
import { createReplayPlayer } from "../../app/features/replays/model/replayPlayer";
import { soundsAt, trackAt, type Sound } from "../../app/features/replays/model/timeline";

const track = (atMs: number, title: string, extra: object = {}) => ({ atMs, durationMs: 60_000, title, artist: "A", isJingle: false, url: `/${title}.mp3`, ...extra });
const show: ReplayShow = {
  id: "r",
  title: "Night",
  hostName: "Sam",
  startedAtUtcMs: 0,
  durationMs: 120_000,
  description: "",
  allowJumping: true,
  tracks: [track(-10_000, "first"), track(50_000, "second"), track(52_000, "ident", { isJingle: true, durationMs: 3_000 }), track(110_000, "gone", { url: null })],
  voice: [{ atMs: 5_000, durationMs: 10_000, url: "/v.webm" }],
};

describe("what a replay plays at a moment", () => {
  it("holds what is on and what is about to be, each at its own place", () => {
    const at = (ms: number) => soundsAt(show, ms).map((sound) => [sound.url, sound.offsetMs]);
    expect(at(0)).toEqual([["/first.mp3", 10_000], ["/v.webm", -5_000]]);
    expect(at(53_000)).toEqual([["/second.mp3", 3_000], ["/ident.mp3", 1_000]]);
  });

  it("names the newest song on, never a jingle", () => {
    expect(trackAt(show, 0)?.title).toBe("first");
    expect(trackAt(show, 53_000)?.title).toBe("second");
    expect(trackAt(show, 200_000)).toBeNull();
  });

  it("reads the server's answer, and nothing from a wrong one", () => {
    expect(showFrom({ replay: { ...show } })).toEqual(show);
    expect(showFrom({ ok: false })).toBeNull();
  });
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function build() {
  const kept: (readonly Sound[])[] = [];
  const calls: string[] = [];
  const player = createReplayPlayer({
    makeContext: () => ({ resume: () => Promise.resolve() }) as AudioContext,
    makeMixer: () => ({ keep: (sounds) => void kept.push(sounds), keepDesk: () => undefined, listen: () => undefined,
    setVolume: () => undefined, pause: () => void calls.push("pause"), close: () => void calls.push("close") }),
    readDuck: () => new Promise(() => undefined),
    now: () => Date.now(),
  });
  return { player, kept, calls };
}

describe("the replay in the player", () => {
  it("moves with the clock, pauses, and carries on from there", () => {
    const t = build();
    t.player.play(show);
    vi.advanceTimersByTime(3_000);
    expect(t.player.state()).toMatchObject({ playing: true, positionMs: 3_000 });
    t.player.pause();
    vi.advanceTimersByTime(5_000);
    expect(t.player.state()).toMatchObject({ playing: false, positionMs: 3_000 });
    t.player.play(show);
    vi.advanceTimersByTime(1_000);
    expect(t.player.state().positionMs).toBe(4_000);
  });

  it("jumps, stops at the end, and starts again from the top", () => {
    const t = build();
    t.player.play(show, 119_000);
    vi.advanceTimersByTime(2_000);
    expect(t.player.state()).toMatchObject({ playing: false, positionMs: 120_000 });
    t.player.play(show);
    expect(t.player.state()).toMatchObject({ playing: true, positionMs: 0 });
  });

  it("drops the sound of one show when another is played or it is closed", () => {
    const t = build();
    t.player.play(show);
    t.player.play({ ...show, id: "other" });
    expect(t.calls).toContain("close");
    t.player.close();
    expect(t.player.state()).toMatchObject({ show: null, playing: false });
  });
});
