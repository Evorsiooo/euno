import fc from "fast-check";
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
      { playlistId: "pl-seq", mode: "sequential", priority: 5, weight: 1, sequentialCursor: null },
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
    expect(seq1?.sequentialCursor).toEqual({ orderIndex: 1, trackId: "seq-a" });
    const seqWrap = pick(
      noOvr.map((p) => (p.playlistId === "pl-seq" ? { ...p, sequentialCursor: seq1?.sequentialCursor ?? null } : p)),
      200_000,
      0,
    );
    expect(seqWrap?.track.trackId).toBe("seq-b");
    expect(seqWrap?.sequentialCursor).toEqual({ orderIndex: 1, trackId: "seq-b" });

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
      { playlistId: "pl-seq", mode: "sequential", priority: 1, weight: 1, sequentialCursor: null },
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
    expect(skipped?.sequentialCursor).toEqual({ orderIndex: 2, trackId: "s-2" });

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
    expect(allBlocked?.sequentialCursor).toEqual({ orderIndex: 1, trackId: "s-1" });
  });

  it("keeps the sequential cursor stable when the playlist changes", () => {
    const mk = (id: string, order: number, n: number) =>
      makeCandidate({ trackId: id, playlistId: "pl-seq", orderIndex: order, artistKey: `a${n}`, albumKey: `al${n}` });
    const [t1, t2, t3, t4] = [mk("t1", 1, 1), mk("t2", 2, 2), mk("t3", 3, 3), mk("t4", 4, 4)] as const;
    const rule = (cursor: { orderIndex: number; trackId: string } | null): PlaylistRule[] => [
      { playlistId: "pl-seq", mode: "sequential", priority: 1, weight: 1, sequentialCursor: cursor },
    ];
    const next = (candidates: TrackCandidate[], cursor: { orderIndex: number; trackId: string } | null) =>
      selector.selectNextTrack({
        nowUtcMs: 1_000_000,
        nonJinglePlayCount: 0,
        currentTrack: null,
        playlists: rule(cursor),
        candidates,
        history: [],
        separation: SEP,
      });

    const afterT1 = { orderIndex: 1, trackId: "t1" };
    // A track added before the cursor does not shift what comes next.
    expect(next([mk("t0", 0, 0), t1, t2, t3], afterT1)?.track.trackId).toBe("t2");
    // The cursor's own track vanishing still resumes at its neighbour.
    expect(next([t2, t3, t4], { orderIndex: 2, trackId: "t2" })?.track.trackId).toBe("t3");
    expect(next([t1, t3, t4], { orderIndex: 2, trackId: "t2" })?.track.trackId).toBe("t3");
    // Past the last track wraps to the first.
    expect(next([t1, t2], { orderIndex: 2, trackId: "t2" })?.track.trackId).toBe("t1");
    // Ties on order break by plain id comparison, not locale.
    const upper = mk("B", 5, 6);
    const lower = mk("a", 5, 7);
    expect(next([lower, upper], null)?.track.trackId).toBe("B");
  });

  it("property: never returns dead air when a playable track exists, and only returns playable tracks", () => {
    const trackArb = fc.record({
      id: fc.integer({ min: 0, max: 30 }),
      playable: fc.boolean(),
      jingle: fc.boolean(),
      duration: fc.constantFrom(0, 1_000, 180_000),
    });
    const modeArb = fc.constantFrom<PlaylistRule["mode"]>("general", "sequential", "fallback");
    fc.assert(
      fc.property(fc.array(trackArb, { maxLength: 20 }), modeArb, fc.integer({ min: 0, max: 1_000 }), (tracks, mode, seed) => {
        const candidates = tracks.map((t, n) =>
          makeCandidate({
            trackId: `t${t.id}-${n}`,
            playlistId: "pl",
            artistKey: `a${n % 3}`,
            albumKey: `al${n % 2}`,
            orderIndex: n % 4,
            isPlayable: t.playable,
            isJingle: t.jingle,
            durationMs: t.duration,
          }),
        );
        const result = selector.selectNextTrack({
          nowUtcMs: 1_000_000,
          nonJinglePlayCount: 3,
          currentTrack: null,
          playlists: [{ playlistId: "pl", mode, priority: 1, weight: 1 }],
          candidates,
          history: [],
          separation: SEP,
          seed,
        });
        const usable = candidates.filter((c) => c.isPlayable && c.durationMs > 0);
        if (usable.length === 0) {
          expect(result).toBeNull();
        } else {
          expect(result).not.toBeNull();
          expect(result?.track.isPlayable).toBe(true);
          expect(result?.track.durationMs).toBeGreaterThan(0);
        }
      }),
    );
  });

  it("property: a sequential playlist visits every track once per lap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), (count) => {
        const candidates = Array.from({ length: count }, (_, n) =>
          makeCandidate({ trackId: `s${String(n).padStart(2, "0")}`, playlistId: "pl", orderIndex: n, artistKey: `a${n}`, albumKey: `al${n}` }),
        );
        let cursor: { orderIndex: number; trackId: string } | null = null;
        const seen: string[] = [];
        for (let n = 0; n < count * 2; n += 1) {
          const result = selector.selectNextTrack({
            nowUtcMs: 1_000_000,
            nonJinglePlayCount: n,
            currentTrack: null,
            playlists: [{ playlistId: "pl", mode: "sequential", priority: 1, weight: 1, sequentialCursor: cursor }],
            candidates,
            history: [],
            separation: SEP,
          });
          cursor = result?.sequentialCursor ?? null;
          seen.push(result?.track.trackId ?? "none");
        }
        const ids = candidates.map((c) => c.trackId);
        expect(seen).toEqual([...ids, ...ids]);
      }),
    );
  });
});

describe("core/automix/trackSelector — no back to back repeat", () => {
  it("never follows a track with itself while another could play, even once every window is broken", () => {
    const one = makeCandidate({ trackId: "one" });
    const two = makeCandidate({ trackId: "two" });
    const history = [one, two].map((c) => ({ trackId: c.trackId, artistKey: c.artistKey, albumKey: c.albumKey, playedAtUtcMs: 99_000, isJingle: false }));
    for (const playlists of [[{ playlistId: "pl-gen", mode: "general" as const, priority: 1, weight: 1 }], []]) {
      for (let seed = 0; seed < 50; seed += 1) {
        const picked = selector.selectNextTrack({ nowUtcMs: 100_000, nonJinglePlayCount: 2, currentTrack: two, playlists, candidates: [one, two], history, separation: SEP, seed });
        expect(picked?.track.trackId).toBe("one");
      }
    }
    // With nothing else to play it repeats rather than go silent.
    expect(selector.selectNextTrack({ nowUtcMs: 100_000, nonJinglePlayCount: 1, currentTrack: two, playlists: [], candidates: [two], history, separation: SEP })?.track.trackId).toBe("two");
  });
});
