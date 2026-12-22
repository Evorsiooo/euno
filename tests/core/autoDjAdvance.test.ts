import { describe, expect, it } from "vitest";
import {
  advanceTimeline,
  BaseTrackSelector,
  EMPTY_AUTO_DJ_STATE,
  onAirItem,
  parseScheduledTimeline,
  upcomingItems,
  type AdvanceInput,
  type AutoDjState,
  type AutoDjTrack,
  type PlaylistRule,
} from "../../core";

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

function track(id: string, over: Partial<AutoDjTrack> & { cueOver?: Partial<AutoDjTrack["cue"]> } = {}): AutoDjTrack {
  const { cueOver, ...rest } = over;
  const durationMs = rest.durationMs ?? 3 * MINUTE;
  const isJingle = rest.isJingle ?? false;
  return {
    trackId: id,
    playlistId: "main",
    artistKey: `artist-${id}`,
    albumKey: `album-${id}`,
    durationMs,
    bpm: null,
    energy: null,
    camelotKey: null,
    weight: 1,
    isJingle,
    isPlayable: true,
    mediaUrl: `https://cdn.test/${id}`,
    title: `Title ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    hidden: isJingle,
    cue: {
      trackId: id, durationMs, bpm: null, beatOffsetMs: null, cueInMs: null, cueOutMs: null, introEndMs: null, outroStartMs: null,
      integratedLufs: -14, truePeakDb: null, allowLoopMix: false, isJingle, ...cueOver,
    },
    ...rest,
  };
}

const GENERAL: PlaylistRule = { playlistId: "main", mode: "general", priority: 0, weight: 1 };

function input(over: Partial<AdvanceInput> = {}): AdvanceInput {
  return {
    channelId: "default",
    nowUtcMs: NOW,
    lookaheadMs: 15 * MINUTE,
    maxNewItems: 20,
    historyLimit: 100,
    tracks: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => track(id)),
    playlists: [GENERAL],
    showPlaylistAt: () => null,
    separation: { trackSeparationMs: 60 * MINUTE, artistSeparationMs: 0, albumSeparationMs: 0 },
    mix: { crossfadeMs: 4_000, minimalMaxCrossfadeMs: 250, targetLufs: -14, loudnessLimits: {}, minTempoRatio: 0.92, maxTempoRatio: 1.08, tempoReturnMs: 20_000 },
    selector: new BaseTrackSelector(),
    ...over,
  };
}

const timelineOf = (state: AutoDjState) => state.items.map((entry) => entry.item);

describe("advanceTimeline", () => {
  it("fills from now until the last item starts beyond the lookahead, overlapping by the crossfade", () => {
    const { state, added } = advanceTimeline(EMPTY_AUTO_DJ_STATE, input());
    const items = timelineOf(state);
    expect(added).toBe(items.length);
    expect(items[0]?.startUtcMs).toBe(NOW);
    expect(items.at(-1)!.startUtcMs).toBeGreaterThanOrEqual(NOW + 15 * MINUTE);
    for (let i = 1; i < items.length; i += 1) {
      expect(items[i]!.startUtcMs).toBe(items[i - 1]!.startUtcMs + items[i - 1]!.durationMs - 4_000);
    }
    expect(parseScheduledTimeline(items).rejected).toBe(0);
  });

  it("does not repeat a track inside its separation window", () => {
    const { state } = advanceTimeline(EMPTY_AUTO_DJ_STATE, input());
    const ids = timelineOf(state).map((item) => item.trackId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("changes nothing while the timeline already reaches far enough", () => {
    const first = advanceTimeline(EMPTY_AUTO_DJ_STATE, input()).state;
    const again = advanceTimeline(first, input({ nowUtcMs: NOW + 1_000 }));
    expect(again.added).toBe(0);
    expect(timelineOf(again.state)).toEqual(timelineOf(first));
  });

  it("keeps what was already on the timeline when it extends it", () => {
    const first = advanceTimeline(EMPTY_AUTO_DJ_STATE, input()).state;
    const later = NOW + 8 * MINUTE;
    const next = advanceTimeline(first, input({ nowUtcMs: later }));
    const kept = upcomingItems(first, later).map((entry) => entry.item);
    expect(next.added).toBeGreaterThan(0);
    expect(timelineOf(next.state).slice(0, kept.length)).toEqual(kept);
  });

  it("is joined where it would be by now after a quiet stretch, as if it had played on", () => {
    const first = advanceTimeline(EMPTY_AUTO_DJ_STATE, input()).state;
    const muchLater = NOW + 24 * 60 * MINUTE;
    const next = advanceTimeline(first, input({ nowUtcMs: muchLater }));
    const current = onAirItem(next.state, muchLater)!.item;
    const start = timelineOf(next.state)[0]!;
    const last = first.items.at(-1)!.item;
    expect(current.startUtcMs).toBeLessThanOrEqual(muchLater);
    expect(current.startUtcMs).toBeGreaterThan(muchLater - current.durationMs);
    expect(muchLater - start.startUtcMs).toBe((muchLater - last.startUtcMs - last.durationMs) % start.durationMs);
  });

  it("stops at the item limit and adds nothing when no track can play", () => {
    expect(advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ maxNewItems: 2 })).added).toBe(2);
    expect(advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ tracks: [] })).added).toBe(0);
  });

  it("honours cue points: playback starts at the start cue and ends at the end cue", () => {
    const tracks = [track("a", { cueOver: { cueInMs: 2_000, cueOutMs: 100_000 } })];
    const [first, second] = timelineOf(advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ tracks, maxNewItems: 2 })).state);
    expect(first).toMatchObject({ cueInMs: 2_000, durationMs: 98_000 });
    expect(second?.startUtcMs).toBe(NOW + 94_000);
  });

  it("cuts straight to and from a jingle", () => {
    const jingle = track("j", { isJingle: true, durationMs: 10_000, playlistId: "ids" });
    const rules: PlaylistRule[] = [GENERAL, { playlistId: "ids", mode: "once_per_x_songs", priority: 0, weight: 1, oncePerSongs: 2 }];
    const items = timelineOf(advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ tracks: [...input().tracks, jingle], playlists: rules, maxNewItems: 8 })).state);
    const at = items.findIndex((item) => item.trackId === "j");
    expect(at).toBe(2);
    expect(items[at]!.startUtcMs).toBe(items[at - 1]!.startUtcMs + items[at - 1]!.durationMs);
    expect(items[at + 1]!.startUtcMs).toBe(items[at]!.startUtcMs + 10_000);
    // Once per two songs: two songs, the jingle, two songs, the jingle.
    expect(items.map((item) => item.trackId === "j")).toEqual([false, false, true, false, false, true, false, false]);
  });

  it("plays a sequential playlist in order, carrying its place across advances", () => {
    const tracks = [1, 2, 3].map((n) => track(`s${n}`, { orderIndex: n }));
    const rules: PlaylistRule[] = [{ ...GENERAL, mode: "sequential" }];
    const separation = { trackSeparationMs: 0, artistSeparationMs: 0, albumSeparationMs: 0 };
    const first = advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ tracks, playlists: rules, separation, maxNewItems: 2 }));
    const second = advanceTimeline(first.state, input({ tracks, playlists: rules, separation, maxNewItems: 2 }));
    expect(timelineOf(second.state).map((item) => item.trackId)).toEqual(["s1", "s2", "s3", "s1"]);
  });

  it("plays only a show's playlist while the show is on", () => {
    const special = track("x", { playlistId: "show" });
    // The usual playlist far outweighs the show's one, so what is heard after the show does not depend on luck.
    const rules: PlaylistRule[] = [{ ...GENERAL, weight: 1_000_000 }, { playlistId: "show", mode: "general", priority: 0, weight: 1 }];
    const showPlaylistAt = (utc: number) => (utc < NOW + 5 * MINUTE ? "show" : null);
    const items = timelineOf(advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ tracks: [...input().tracks, special], playlists: rules, showPlaylistAt })).state);
    expect(items.filter((item) => item.startUtcMs < NOW + 5 * MINUTE).every((item) => item.trackId === "x")).toBe(true);
    expect(items.filter((item) => item.startUtcMs > NOW + 9 * MINUTE).some((item) => item.trackId !== "x")).toBe(true);
  });

  it("keeps a show's sequential playlist in order, with station IDs still playing", () => {
    const show = [1, 2, 3, 4].map((n) => track(`s${n}`, { orderIndex: n, playlistId: "show" }));
    const jingle = track("j", { isJingle: true, playlistId: "ids", durationMs: 10_000 });
    const rules: PlaylistRule[] = [
      GENERAL,
      { playlistId: "show", mode: "sequential", priority: 0, weight: 1 },
      { playlistId: "ids", mode: "once_per_x_songs", priority: 0, weight: 1, oncePerSongs: 2 },
    ];
    const items = timelineOf(advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ tracks: [...input().tracks, ...show, jingle], playlists: rules, showPlaylistAt: () => "show", maxNewItems: 6 })).state);
    expect(items.map((item) => item.trackId)).toEqual(["s1", "s2", "j", "s3", "s4", "j"]);
  });
});

describe("playlists limited to certain hours", () => {
  const night = (id: string) => track(id, { playlistId: "night" });
  const tracks = [...input().tracks, ...["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8"].map(night)];
  const playlists: PlaylistRule[] = [GENERAL, { playlistId: "night", mode: "general", priority: 0, weight: 1 }];
  const listsOf = (over: Partial<AdvanceInput>) =>
    timelineOf(advanceTimeline(EMPTY_AUTO_DJ_STATE, input({ tracks, playlists, ...over })).state).map((item) => (item.trackId.startsWith("n") ? "night" : "main"));

  it("take over while they are open and stay out while they are closed", () => {
    expect(new Set(listsOf({ timedPlaylists: new Map([["night", () => true]]) }))).toEqual(new Set(["night"]));
    expect(new Set(listsOf({ timedPlaylists: new Map([["night", () => false]]) }))).toEqual(new Set(["main"]));
  });

  it("play nothing while closed, even when no open playlist has a track", () => {
    const closed = new Map([["night", () => false]]);
    expect(listsOf({ tracks: tracks.filter((entry) => entry.playlistId === "night"), timedPlaylists: closed })).toEqual([]);
  });

  it("are judged at the time each track starts", () => {
    const lists = listsOf({ timedPlaylists: new Map([["night", (utcMs: number) => utcMs >= NOW + 7 * MINUTE]]) });
    expect(lists.slice(0, 4)).toEqual(["main", "main", "main", "night"]);
  });

  it("give way to the playlist of a show on air", () => {
    const lists = listsOf({ timedPlaylists: new Map([["night", () => true]]), showPlaylistAt: () => "main" });
    expect(new Set(lists)).toEqual(new Set(["main"]));
  });
});
