import { describe, expect, it } from "vitest";
import {
  advanceTimeline,
  BaseTrackSelector,
  EMPTY_AUTO_DJ_STATE,
  editTimeline,
  onAirItem,
  playableItems,
  upcomingItems,
  type AdvanceInput,
  type AutoDjState,
  type AutoDjTrack,
  type PlaylistRule,
  type QueueEdit,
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


const DELAY = 6_000;
const AT = NOW + 30_000;
const filled = (): AutoDjState => advanceTimeline(EMPTY_AUTO_DJ_STATE, input()).state;
const edit = (state: AutoDjState, change: QueueEdit, nowUtcMs = AT) =>
  editTimeline(state, change, { channelId: "default", nowUtcMs, delayMs: DELAY, mix: input().mix });
const ids = (state: AutoDjState) => state.items.map(({ item }) => item.trackId);
const starts = (state: AutoDjState) => state.items.map(({ item }) => item.startUtcMs);

describe("editTimeline", () => {
  it("skip cuts the track on air shortly from now and starts the next one there", () => {
    const before = filled();
    const after = edit(before, { type: "skip" })!;
    expect(ids(after)).toEqual(ids(before));
    const [cut, next] = after.items;
    expect(cut!.item).toMatchObject({ itemId: before.items[0]!.item.itemId, durationMs: 30_000 + DELAY + 4_000 });
    expect(next!.item.startUtcMs).toBe(AT + DELAY);
    expect(next!.item.itemId).not.toBe(before.items[1]!.item.itemId);
    expect(onAirItem(after, AT + DELAY)?.item.trackId).toBe(before.items[1]!.item.trackId);
    expect(starts(after)).toEqual([...starts(after)].sort((a, b) => a - b));
    // The play history moves with the timeline, so repeats are still kept apart.
    expect(after.history.map((entry) => entry.playedAtUtcMs)).toEqual(starts(after));
    expect(after.history.every((entry) => entry.artistKey.startsWith("artist-"))).toBe(true);
  });

  it("skip does nothing when the track is ending or nothing is on air", () => {
    const state = filled();
    expect(edit(state, { type: "skip" }, NOW + 3 * MINUTE - 5_000)).toBeNull();
    expect(edit(EMPTY_AUTO_DJ_STATE, { type: "skip" })).toBeNull();
  });

  it("adds a track to play next, or at the end, without touching the one on air", () => {
    const before = filled();
    const added = track("zz");
    const next = edit(before, { type: "add", track: added, position: "next" })!;
    expect(ids(next)).toEqual([ids(before)[0], "zz", ...ids(before).slice(1)]);
    expect(next.items[0]).toBe(before.items[0]);
    expect(next.items[1]!.item.startUtcMs).toBe(before.items[1]!.item.startUtcMs);
    expect(next.nonJinglePlayCount).toBe(before.nonJinglePlayCount + 1);
    const last = edit(before, { type: "add", track: added, position: "end" })!;
    expect(ids(last)).toEqual([...ids(before), "zz"]);
    expect(upcomingItems(last, AT).at(-1)!.item.startUtcMs).toBeGreaterThan(before.items.at(-1)!.item.startUtcMs);
  });

  it("moves and removes upcoming tracks, never the one on air or about to start", () => {
    const before = filled();
    const [first, second, third] = before.items.map(({ item }) => item);
    const down = edit(before, { type: "move", itemId: second!.itemId, direction: "down" })!;
    expect(ids(down).slice(0, 3)).toEqual([first!.trackId, third!.trackId, second!.trackId]);
    const up = edit(before, { type: "move", itemId: third!.itemId, direction: "up" })!;
    expect(ids(up)).toEqual(ids(down));
    const top = edit(before, { type: "move", itemId: third!.itemId, direction: "top" })!;
    expect(ids(top)).toEqual(ids(down));
    const fourth = before.items[3]!.item;
    const dragged = edit(before, { type: "move", itemId: fourth.itemId, ontoItemId: second!.itemId })!;
    expect(ids(dragged).slice(0, 4)).toEqual([first!.trackId, fourth.trackId, second!.trackId, third!.trackId]);
    expect(edit(before, { type: "move", itemId: second!.itemId, ontoItemId: first!.itemId })).toBeNull();
    const gone = edit(before, { type: "remove", itemId: second!.itemId })!;
    expect(ids(gone)).toEqual([first!.trackId, ...ids(before).slice(2)]);
    expect(gone.history).toHaveLength(gone.items.length);
    expect(edit(before, { type: "move", itemId: second!.itemId, direction: "up" })).toBeNull();
    expect(edit(before, { type: "remove", itemId: first!.itemId })).toBeNull();
    expect(edit(before, { type: "remove", itemId: second!.itemId }, second!.startUtcMs - DELAY + 1)).toBeNull();
    expect(edit(before, { type: "remove", itemId: "unknown" })).toBeNull();
  });
});

describe("pause and resume", () => {
  it("nothing plays past the pause, and resuming carries on from the same place", () => {
    const before = filled();
    const paused = edit(before, { type: "pause" })!;
    const at = AT + DELAY;
    expect(paused.pausedAtUtcMs).toBe(at);
    const heard = playableItems(paused);
    expect(heard).toHaveLength(1);
    expect(heard[0]!.item.startUtcMs + heard[0]!.item.durationMs).toBe(at);

    const resumed = edit(paused, { type: "resume" }, AT + 5 * MINUTE)!;
    const back = AT + 5 * MINUTE + DELAY;
    expect(resumed.pausedAtUtcMs).toBeUndefined();
    expect(ids(resumed)).toEqual(ids(before));
    const [current, next] = resumed.items;
    expect(current!.item).toMatchObject({ startUtcMs: back, cueInMs: at - NOW, durationMs: before.items[0]!.item.durationMs - (at - NOW) });
    expect(next!.item.startUtcMs).toBe(before.items[1]!.item.startUtcMs + (back - at));
    expect(current!.item.itemId).not.toBe(before.items[0]!.item.itemId);
    expect(resumed.nonJinglePlayCount).toBe(before.nonJinglePlayCount);
  });

  it("resuming before listeners heard the pause changes nothing", () => {
    const before = filled();
    expect(edit(edit(before, { type: "pause" })!, { type: "resume" }, AT + 1_000)).toEqual(before);
  });

  it("refuses a second pause, a resume that was never paused and a skip while paused", () => {
    const paused = edit(filled(), { type: "pause" })!;
    expect(edit(paused, { type: "pause" })).toBeNull();
    expect(edit(filled(), { type: "resume" })).toBeNull();
    expect(edit(paused, { type: "skip" }, AT + MINUTE)).toBeNull();
  });

  it("still lets the DJ arrange the queue while paused, as of the pause", () => {
    const paused = edit(filled(), { type: "pause" })!;
    const target = paused.items[2]!.item;
    const after = edit(paused, { type: "move", itemId: target.itemId, direction: "up" }, AT + 30 * MINUTE)!;
    expect(ids(after)[1]).toBe(target.trackId);
    expect(after.pausedAtUtcMs).toBe(paused.pausedAtUtcMs);
  });
});

describe("dropping deleted tracks", () => {
  it("takes them out of what is to come", () => {
    const before = filled();
    const gone = before.items[2]!.item.trackId;
    const after = edit(before, { type: "drop", trackIds: [gone] })!;
    expect(ids(after)).not.toContain(gone);
    expect(ids(after)).toHaveLength(before.items.length - 1);
    expect(starts(after)).toEqual([...starts(after)].sort((a, b) => a - b));
  });

  it("does not leave a song next to itself where a gap closes", () => {
    const two = input({ tracks: [track("a"), track("b")], separation: { trackSeparationMs: 0, artistSeparationMs: 0, albumSeparationMs: 0 } });
    const before = advanceTimeline(EMPTY_AUTO_DJ_STATE, two).state;
    const gone = before.items[1]!.item.trackId;
    const after = editTimeline(before, { type: "drop", trackIds: [gone] }, { channelId: "default", nowUtcMs: AT, delayMs: DELAY, mix: two.mix })!;
    expect(after.items).toEqual([before.items[0]]);
  });

  it("cuts the one on air, and does nothing for a track that is not queued", () => {
    const before = filled();
    const onAir = before.items[0]!.item.trackId;
    const after = edit(before, { type: "drop", trackIds: [onAir] })!;
    expect(after.items[0]!.item.durationMs).toBeLessThan(before.items[0]!.item.durationMs);
    expect(after.items[1]!.item.startUtcMs).toBeLessThan(before.items[1]!.item.startUtcMs);
    expect(edit(before, { type: "drop", trackIds: ["nothing"] })).toBeNull();
  });

  it("does not carry a deleted paused track on", () => {
    const paused = edit(filled(), { type: "pause" })!;
    const onAir = paused.items[0]!.item.trackId;
    expect(ids(edit(paused, { type: "drop", trackIds: [onAir] })!)).not.toContain(onAir);
  });
});

describe("resume after the paused track was deleted", () => {
  it("starts the next track straight away, however much of the deleted one was left", () => {
    const paused = edit(filled(), { type: "pause" })!;
    const [onAir, next] = ids(paused);
    const dropped = edit(paused, { type: "drop", trackIds: [onAir!] }, AT + MINUTE)!;
    const resumedAt = AT + 2 * MINUTE;
    const resumed = edit(dropped, { type: "resume" }, resumedAt)!;
    const first = resumed.items[0]!.item;
    expect(first.trackId).toBe(next);
    expect(first.startUtcMs).toBe(resumedAt + DELAY);
  });
});

describe("re-picking after playlists or the schedule change", () => {
  const all = (state: AutoDjState) => edit(state, { type: "repick" });

  it("drops what was lined up and keeps the one on air", () => {
    const before = filled();
    const after = all(before)!;
    expect(after.items).toEqual([before.items[0]]);
    expect(after.history.map((entry) => entry.playedAtUtcMs)).toEqual(starts(after));
    expect(after.nonJinglePlayCount).toBe(1);
    expect(all(after)).toBeNull();
    expect(all(EMPTY_AUTO_DJ_STATE)).toBeNull();
  });

  it("keeps the songs a DJ queued or moved, in their order, right behind what is on air", () => {
    const added = edit(filled(), { type: "add", track: track("z"), position: "end" })!;
    const moved = added.items[3]!.item;
    const arranged = edit(added, { type: "move", itemId: moved.itemId, direction: "up" })!;
    const after = all(arranged)!;
    expect(ids(after).slice(1)).toEqual([moved.trackId, "z"]);
    expect(starts(after)[1]).toBeLessThanOrEqual(NOW + 3 * MINUTE);
    // Retimed again, they are still the DJ's.
    expect(after.items.slice(1).every((entry) => entry.queued === true)).toBe(true);
    expect(all(after)).toBeNull();
  });

  it("gives an ordered playlist its place back", () => {
    const tracks = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id, orderIndex) => ({ ...track(id), orderIndex }));
    const ordered = input({ tracks, playlists: [{ playlistId: "main", mode: "sequential", priority: 0, weight: 1 }] });
    const before = advanceTimeline(EMPTY_AUTO_DJ_STATE, ordered).state;
    const after = editTimeline(before, { type: "repick" }, { channelId: "default", nowUtcMs: AT, delayMs: DELAY, mix: ordered.mix })!;
    const again = advanceTimeline(after, { ...ordered, nowUtcMs: AT }).state;
    expect(ids(again).slice(0, before.items.length)).toEqual(ids(before));
  });
});
