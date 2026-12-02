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

describe("core/automix/trackSelector — rotation modes & boundaries", () => {
  it("validates inputs, exposes id, and returns null on empty/unplayable pools", () => {
    expect(selector.id).toBe("base-autodj");
    expect(() =>
      selector.selectNextTrack({
        nowUtcMs: Number.NaN,
        nonJinglePlayCount: 0,
        currentTrack: null,
        playlists: [],
        candidates: [],
        history: [],
        separation: SEP,
      }),
    ).toThrow("nowUtcMs must be a finite");

    expect(() =>
      selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 0,
        currentTrack: null,
        playlists: [],
        candidates: [makeCandidate()],
        history: [{ trackId: "x", artistKey: "a", albumKey: "al", playedAtUtcMs: Number.NaN, isJingle: false }],
        separation: SEP,
      }),
    ).toThrow("playedAtUtcMs must be a finite");

    expect(
      selector.selectNextTrack({
        nowUtcMs: 100_000,
        nonJinglePlayCount: 0,
        currentTrack: null,
        playlists: [{ playlistId: "pl-gen", mode: "general", priority: 1, weight: 1 }],
        candidates: [makeCandidate({ isPlayable: false }), makeCandidate({ durationMs: 0 })],
        history: [],
        separation: SEP,
      }),
    ).toBeNull();
  });

  it("prioritizes all 6 rotation modes, once-per-X boundaries, and playlist priority", () => {
    const candidates = [
      makeCandidate({ trackId: "ovr", playlistId: "pl-ovr", artistKey: "a1", albumKey: "al1" }),
      makeCandidate({ trackId: "songs", playlistId: "pl-songs", artistKey: "a2", albumKey: "al2" }),
      makeCandidate({ trackId: "mins", playlistId: "pl-mins", artistKey: "a3", albumKey: "al3" }),
      makeCandidate({ trackId: "seq-b", playlistId: "pl-seq", orderIndex: 1, artistKey: "a4", albumKey: "al4" }),
      makeCandidate({ trackId: "seq-a", playlistId: "pl-seq", orderIndex: 1, artistKey: "a5", albumKey: "al5" }),
      makeCandidate({ trackId: "gen-hi", playlistId: "pl-gen-hi", artistKey: "a6", albumKey: "al6" }),
      makeCandidate({ trackId: "gen-lo", playlistId: "pl-gen-lo", artistKey: "a7", albumKey: "al7" }),
      makeCandidate({ trackId: "fb", playlistId: "pl-fb", artistKey: "a8", albumKey: "al8" }),
    ];
    const playlists: PlaylistRule[] = [
      { playlistId: "pl-empty", mode: "scheduled_override", priority: 99, weight: 1, isActiveSchedule: true },
      { playlistId: "pl-ovr", mode: "scheduled_override", priority: 1, weight: 1, isActiveSchedule: true },
      { playlistId: "pl-songs-zero", mode: "once_per_x_songs", priority: 99, weight: 1, oncePerSongs: 0 },
      { playlistId: "pl-songs", mode: "once_per_x_songs", priority: 1, weight: 1, oncePerSongs: 3, lastTriggeredTrackCount: 3 },
      { playlistId: "pl-mins-zero", mode: "once_per_x_minutes", priority: 99, weight: 1, oncePerMinutes: 0 },
      { playlistId: "pl-mins", mode: "once_per_x_minutes", priority: 1, weight: 1, oncePerMinutes: 10, lastTriggeredUtcMs: 100_000 },
      { playlistId: "pl-seq", mode: "sequential", priority: 5, weight: 1, nextSequentialIndex: 0 },
      { playlistId: "pl-gen-hi", mode: "general", priority: 2, weight: 1 },
      { playlistId: "pl-gen-lo", mode: "general", priority: 1, weight: 1000 },
      { playlistId: "pl-fb", mode: "fallback", priority: 1, weight: 1 },
    ];
    const pick = (pls: PlaylistRule[], nowUtcMs: number, count: number) =>
      selector.selectNextTrack({
        nowUtcMs,
        nonJinglePlayCount: count,
        currentTrack: null,
        playlists: pls,
        candidates,
        history: [],
        separation: SEP,
        seed: 7,
      });

    expect(pick(playlists, 700_000, 6)?.mode).toBe("scheduled_override");
    const noOvr = playlists.map((p) => (p.mode === "scheduled_override" ? { ...p, isActiveSchedule: false } : p));
    expect(pick(noOvr, 700_000, 6)?.mode).toBe("once_per_x_songs");
    expect(pick(noOvr, 699_999, 5)?.mode).toBe("sequential");
    expect(pick(noOvr, 700_000, 5)?.mode).toBe("once_per_x_minutes");

    const minsFirst = noOvr.map((p) => (p.playlistId === "pl-mins" ? { ...p, lastTriggeredUtcMs: null } : p));
    expect(pick(minsFirst, 100_000, 0)?.playlistId).toBe("pl-mins");

    const seq1 = pick(noOvr, 200_000, 0);
    expect(seq1?.track.trackId).toBe("seq-a");
    expect(seq1?.nextSequentialIndex).toBe(1);
    const seqWrap = pick(
      noOvr.map((p) => (p.playlistId === "pl-seq" ? { ...p, nextSequentialIndex: 1 } : p)),
      200_000,
      0,
    );
    expect(seqWrap?.track.trackId).toBe("seq-b");
    expect(seqWrap?.nextSequentialIndex).toBe(0);

    const noSeq = noOvr.filter(
      (p) => p.mode !== "sequential" && p.mode !== "once_per_x_songs" && p.mode !== "once_per_x_minutes",
    );
    expect(pick(noSeq, 200_000, 0)?.playlistId).toBe("pl-gen-hi");
  });

  it("handles fallback playlists, orphan fallback pools, and sequential separation fallback", () => {
    const fbRes = selector.selectNextTrack({
      nowUtcMs: 200_000,
      nonJinglePlayCount: 0,
      currentTrack: null,
      playlists: [{ playlistId: "pl-fb", mode: "fallback", priority: 1, weight: 1 }],
      candidates: [makeCandidate({ trackId: "fb", playlistId: "pl-fb" })],
      history: [],
      separation: SEP,
    });
    expect(fbRes?.mode).toBe("fallback");
    expect(fbRes?.relaxationLevel).toBe("fallback");

    const orphanFb = selector.selectNextTrack({
      nowUtcMs: 200_000,
      nonJinglePlayCount: 0,
      currentTrack: makeCandidate({ bpm: 120, energy: 0.7, camelotKey: "8A" }),
      playlists: [],
      candidates: [
        makeCandidate({ trackId: "low", playlistId: "unmapped", weight: 0.01, bpm: 160, energy: 0.1, camelotKey: "2B" }),
        makeCandidate({ trackId: "high", playlistId: "unmapped", weight: 100, bpm: 120, energy: 0.7, camelotKey: "8A" }),
      ],
      history: [],
      separation: SEP,
      seed: 12,
    });
    expect(orphanFb?.mode).toBe("fallback");
    expect(orphanFb?.relaxationLevel).toBe("fallback");
    expect(orphanFb?.track.trackId).toBe("high");

    const tA = makeCandidate({ trackId: "s-1", playlistId: "pl-seq", orderIndex: 1, artistKey: "a1", albumKey: "al1" });
    const tB = makeCandidate({ trackId: "s-2", playlistId: "pl-seq", orderIndex: 2, artistKey: "a2", albumKey: "al2" });
    const seqPl: PlaylistRule[] = [
      { playlistId: "pl-seq", mode: "sequential", priority: 1, weight: 1, nextSequentialIndex: 0 },
    ];

    const skipped = selector.selectNextTrack({
      nowUtcMs: 100_000,
      nonJinglePlayCount: 1,
      currentTrack: null,
      playlists: seqPl,
      candidates: [tA, tB],
      history: [{ trackId: "s-1", artistKey: "a1", albumKey: "al1", playedAtUtcMs: 90_000, isJingle: false }],
      separation: SEP,
    });
    expect(skipped?.track.trackId).toBe("s-2");
    expect(skipped?.relaxationLevel).toBe("strict");
    expect(skipped?.nextSequentialIndex).toBe(0);

    const allBlocked = selector.selectNextTrack({
      nowUtcMs: 100_000,
      nonJinglePlayCount: 2,
      currentTrack: null,
      playlists: seqPl,
      candidates: [tA, tB],
      history: [
        { trackId: "s-1", artistKey: "a1", albumKey: "al1", playedAtUtcMs: 90_000, isJingle: false },
        { trackId: "s-2", artistKey: "a2", albumKey: "al2", playedAtUtcMs: 95_000, isJingle: false },
      ],
      separation: SEP,
    });
    expect(allBlocked?.track.trackId).toBe("s-1");
    expect(allBlocked?.relaxationLevel).toBe("relaxed_all");
    expect(allBlocked?.nextSequentialIndex).toBe(1);
  });
});
