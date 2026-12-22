import { describe, expect, it } from "vitest";
import { deskAt, deskSpans, deskTrackAt, type DeskEvent, type ReplayDesk } from "../../app/features/replays/model/deskReplay";
import { listedSongs, soundsAt, trackAt } from "../../app/features/replays/model/timeline";
import type { ReplayShow } from "../../app/features/replays/model/replayData";

const track = (title: string, ms: number) => ({ url: `https://cdn.test/${title}`, title, artist: "", durationMs: ms, gainDb: 0 });
const event = (atMs: number, type: string, payload: Record<string, unknown>): DeskEvent => ({ atMs, type, payload });
const desk: ReplayDesk = {
  holdMs: 5_000,
  tracks: { a: track("Desk A", 20_000), b: track("Desk B", 60_000) },
  events: [
    event(1_000, "deck.load", { deckId: "A", trackId: "a", cueInMs: 0 }),
    event(10_000, "deck.play", { deckId: "A", positionMs: 0 }),
    // Cued with the crossfader away: listeners hear nothing of it.
    event(40_000, "crossfader.set", { position: -1, curve: "equal_power" }),
    event(41_000, "deck.load", { deckId: "B", trackId: "b", cueInMs: 0 }),
    event(42_000, "deck.play", { deckId: "B", positionMs: 0 }),
    event(50_000, "crossfader.set", { position: 1, curve: "equal_power" }),
    event(60_000, "deck.pause", { deckId: "B", positionMs: 18_000 }),
  ],
};
const show = {
  id: "r", title: "", hostName: "", startedAtUtcMs: 0, durationMs: 120_000, description: "", allowJumping: true, voice: [], desk,
  tracks: [{ atMs: 0, durationMs: 30_000, title: "Scheduled", artist: "", isJingle: false, url: "https://cdn.test/s" }, { atMs: 70_000, durationMs: 30_000, title: "After", artist: "", isJingle: false, url: "https://cdn.test/after" }],
} satisfies ReplayShow;

describe("the desk of a replay", () => {
  it("is heard from a deck's start to the end of its track, plus the admin's silence", () => {
    expect(deskSpans(desk, 120_000)).toEqual([{ fromMs: 10_000, toMs: 35_000 }, { fromMs: 50_000, toMs: 65_000 }]);
  });

  it("stands where it stood at any moment, and names the track mostly heard", () => {
    expect(deskAt(desk, 15_000).decks.A).toMatchObject({ trackId: "a", playing: true, positionAtUtcMs: 10_000 });
    expect(deskTrackAt(desk, 55_000)?.title).toBe("Desk B");
  });

  it("lists a scheduled song that played on after the desk, from where it was heard", () => {
    const long = { ...show, tracks: [{ atMs: 20_000, durationMs: 30_000, title: "Ran on", artist: "", isJingle: false, url: "x" }] };
    expect(listedSongs(long).map((t) => [t.title, t.atMs])).toEqual([["Desk A", 10_000], ["Ran on", 35_000], ["Desk B", 50_000]]);
  });

  it("takes the place of the schedule's music and its names while it is heard", () => {
    expect(soundsAt(show, 5_000).map((s) => s.url)).toEqual(["https://cdn.test/s"]);
    expect(soundsAt(show, 15_000)).toEqual([]);
    expect(trackAt(show, 15_000)?.title).toBe("Desk A");
    expect(trackAt(show, 80_000)?.title).toBe("After");
    expect(listedSongs(show).map((t) => t.title)).toEqual(["Scheduled", "Desk A", "Desk B", "After"]);
  });
});
