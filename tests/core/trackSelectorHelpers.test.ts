import { describe, expect, it } from "vitest";
import {
  BaseTrackSelector,
  type PlaylistRule,
  type TrackCandidate,
} from "../../core";

function makeCandidate(overrides: Partial<TrackCandidate> = {}): TrackCandidate {
  return {
    trackId: "tr-1",
    playlistId: "pl-gen",
    artistKey: "artist-a",
    albumKey: "album-a",
    durationMs: 180_000,
    bpm: 124,
    energy: 0.7,
    camelotKey: "8A",
    weight: 1,
    isJingle: false,
    isPlayable: true,
    ...overrides,
  };
}

const SEP = { trackSeparationMs: 60_000, artistSeparationMs: 30_000, albumSeparationMs: 20_000 };
const selector = new BaseTrackSelector();

describe("core/automix/trackSelectorHelpers — separation, Camelot, flow, weights", () => {
  const genPl: PlaylistRule[] = [{ playlistId: "pl-gen", mode: "general", priority: 1, weight: 1 }];

  it("enforces separation boundaries, empty keys, out-of-order history, and jingle isolation", () => {
    const tSame = makeCandidate({ trackId: "same", artistKey: "", albumKey: "" });
    const emptyKeyPick = selector.selectNextTrack({
      nowUtcMs: 100_000,
      nonJinglePlayCount: 1,
      currentTrack: null,
      playlists: genPl,
      candidates: [tSame],
      history: [{ trackId: "other", artistKey: "", albumKey: "", playedAtUtcMs: 99_000, isJingle: false }],
      separation: SEP,
    });
    expect(emptyKeyPick?.relaxationLevel).toBe("strict");

    const blockedAt59999 = selector.selectNextTrack({
      nowUtcMs: 159_999,
      nonJinglePlayCount: 1,
      currentTrack: null,
      playlists: genPl,
      candidates: [makeCandidate({ trackId: "t1", artistKey: "a1", albumKey: "al1" })],
      history: [
        { trackId: "t1", artistKey: "a1", albumKey: "al1", playedAtUtcMs: 100_000, isJingle: false },
        { trackId: "t1", artistKey: "a1", albumKey: "al1", playedAtUtcMs: 50_000, isJingle: false },
      ],
      separation: SEP,
    });
    expect(blockedAt59999?.relaxationLevel).toBe("relaxed_all");

    const clearAt60000 = selector.selectNextTrack({
      nowUtcMs: 160_000,
      nonJinglePlayCount: 1,
      currentTrack: null,
      playlists: genPl,
      candidates: [makeCandidate({ trackId: "t1", artistKey: "a1", albumKey: "al1" })],
      history: [
        { trackId: "t1", artistKey: "a1", albumKey: "al1", playedAtUtcMs: 100_000, isJingle: false },
        { trackId: "t1", artistKey: "a1", albumKey: "al1", playedAtUtcMs: 50_000, isJingle: false },
      ],
      separation: SEP,
    });
    expect(clearAt60000?.relaxationLevel).toBe("strict");

    expect(
      selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 1,
        currentTrack: null,
        playlists: genPl,
        candidates: [makeCandidate({ trackId: "t1", lastPlayedUtcMs: 90_000 })],
        history: [],
        separation: { trackSeparationMs: 0, artistSeparationMs: 0, albumSeparationMs: 0 },
      })?.relaxationLevel,
    ).toBe("strict");
    expect(
      selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 1,
        currentTrack: null,
        playlists: genPl,
        candidates: [makeCandidate({ trackId: "t1", lastPlayedUtcMs: 90_000 })],
        history: [],
        separation: SEP,
      })?.relaxationLevel,
    ).toBe("relaxed_all");

    const jingle = makeCandidate({ trackId: "j-1", playlistId: "pl-j", artistKey: "art-1", albumKey: "alb-1", isJingle: true });
    expect(
      selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 1,
        currentTrack: null,
        playlists: [{ playlistId: "pl-j", mode: "general", priority: 1, weight: 1 }],
        candidates: [jingle],
        history: [{ trackId: "j-1", artistKey: "art-1", albumKey: "alb-1", playedAtUtcMs: 99_000, isJingle: true }],
        separation: SEP,
      })?.relaxationLevel,
    ).toBe("relaxed_all");
    expect(
      selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 1,
        currentTrack: null,
        playlists: genPl,
        candidates: [makeCandidate({ trackId: "m-1", artistKey: "art-1", albumKey: "alb-1" })],
        history: [{ trackId: "j-1", artistKey: "art-1", albumKey: "alb-1", playedAtUtcMs: 99_000, isJingle: true }],
        separation: SEP,
      })?.relaxationLevel,
    ).toBe("strict");
  });

  it("scores Camelot harmonic distances, BPM/energy ratios, null/zero signals, and weighted picks", () => {
    const flowFor = (cur: Partial<TrackCandidate>, cand: Partial<TrackCandidate>) =>
      selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 1,
        currentTrack: makeCandidate({ bpm: null, energy: null, camelotKey: null, ...cur }),
        playlists: genPl,
        candidates: [makeCandidate({ bpm: null, energy: null, camelotKey: null, ...cand })],
        history: [],
        separation: SEP,
      })?.flowScore;

    expect(flowFor({}, {})).toBe(0.5);
    expect(flowFor({ bpm: 0 }, { bpm: 120 })).toBe(0.5);
    expect(flowFor({ bpm: 120 }, { bpm: 0 })).toBe(0.5);
    for (const badKey of ["13A", "0A", "8C", "x8A", "8Ax"]) {
      expect(flowFor({ camelotKey: "8A" }, { camelotKey: badKey })).toBe(0.5);
    }

    expect(flowFor({ camelotKey: " 8A " }, { camelotKey: "8A" })).toBe(1.0);
    expect(flowFor({ camelotKey: "12A" }, { camelotKey: "1A" })).toBe(0.85);
    expect(flowFor({ camelotKey: "8A" }, { camelotKey: "8B" })).toBe(0.85);
    expect(flowFor({ camelotKey: "8A" }, { camelotKey: "10A" })).toBe(0.5);
    expect(flowFor({ camelotKey: "8A" }, { camelotKey: "10B" })).toBe(0.5);
    expect(flowFor({ camelotKey: "8A" }, { camelotKey: "9B" })).toBe(0.25);
    expect(flowFor({ camelotKey: "8A" }, { camelotKey: "12A" })).toBe(0.25);

    expect(flowFor({ bpm: 120 }, { bpm: 135 })).toBeCloseTo(0.5, 6);
    expect(flowFor({ bpm: 100 }, { bpm: 130 })).toBe(0);
    expect(flowFor({ energy: 0.2 }, { energy: 0.6 })).toBeCloseTo(0.5, 6);
    expect(flowFor({ energy: 0 }, { energy: 1 })).toBe(0);

    const heavyPool = [
      makeCandidate({ trackId: "w-zero", weight: 0 }),
      makeCandidate({ trackId: "w-nan", weight: Number.NaN }),
      makeCandidate({ trackId: "w-heavy", weight: 500 }),
    ];
    let heavyWins = 0;
    for (let seed = 1; seed <= 20; seed += 1) {
      const res = selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 0,
        currentTrack: null,
        playlists: genPl,
        candidates: heavyPool,
        history: [],
        separation: SEP,
        seed,
      });
      if (res?.track.trackId === "w-heavy") {
        heavyWins += 1;
      }
    }
    expect(heavyWins).toBeGreaterThan(15);

    const two = [makeCandidate({ trackId: "first", weight: 1 }), makeCandidate({ trackId: "second", weight: 1 })];
    const seen = new Set<string>();
    for (let seed = 1; seed <= 20; seed += 1) {
      const res = selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 0,
        currentTrack: null,
        playlists: genPl,
        candidates: two,
        history: [],
        separation: SEP,
        seed,
      });
      if (res !== null) {
        seen.add(res.track.trackId);
      }
    }
    expect(seen).toEqual(new Set(["first", "second"]));
  });
});
