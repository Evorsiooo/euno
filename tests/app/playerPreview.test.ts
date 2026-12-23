import { describe, expect, it } from "vitest";
import { onAirAt } from "../../app/features/player/model/tracks";

const info = (title: string) => ({ title, artist: "A", album: "", coverUrl: null });
const tracks = new Map([["a", info("First")], ["b", info("Second")]]);
const items = [
  { trackId: "a", startUtcMs: 1_000, durationMs: 10_000 },
  { trackId: "b", startUtcMs: 9_000, durationMs: 10_000 },
  { trackId: "hidden", startUtcMs: 19_000, durationMs: 5_000 },
];

describe("what the bar names before Play", () => {
  it("names the newest track that has started, and says when the next one does", () => {
    expect(onAirAt(items, tracks, 2_000)).toEqual({ info: info("First"), nextInMs: 7_000 });
    expect(onAirAt(items, tracks, 9_000)).toEqual({ info: info("Second"), nextInMs: 10_000 });
  });

  it("names nothing for a hidden track, before the list, after it, or with no list", () => {
    expect(onAirAt(items, tracks, 20_000)).toEqual({ info: null, nextInMs: 4_000 });
    expect(onAirAt(items, tracks, 500)).toEqual({ info: null, nextInMs: null });
    expect(onAirAt(items, tracks, 30_000)).toEqual({ info: null, nextInMs: null });
    expect(onAirAt([], tracks, 1_000)).toEqual({ info: null, nextInMs: null });
  });
});
