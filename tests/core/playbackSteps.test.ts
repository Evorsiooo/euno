import { describe, expect, it } from "vitest";
import { mediaMs, monoMs, parseScheduledTimeline, utcMs, type PlaybackCommand, type PlaybackMachineConfig } from "../../core";
import { makeItem, SERVER_OFFSET_MS } from "./support/playbackSim";
import { Rig } from "./support/rig";

const t = monoMs;
const FAR: PlaybackMachineConfig = { suspendGapMs: 1e9, driftCheckIntervalMs: 1e9, clockStaleAfterMs: 1e9, stallThresholdMs: 1e9, loadTimeoutMs: 1e9, timelineRefreshLeadMs: 0, preloadLeadMs: 0 };

function playing(config: PlaybackMachineConfig = FAR, items = [makeItem("t1", 0, 600_000)]): Rig {
  const rig = new Rig(config);
  rig.start(items);
  rig.ready("A", 1_200);
  return rig;
}

const gen = (rig: Rig, deck: "A" | "B"): number => rig.state.decks[deck].slot?.generation ?? -1;
const of = <T extends PlaybackCommand["type"]>(cmds: readonly PlaybackCommand[], type: T) => cmds.filter((c): c is Extract<PlaybackCommand, { type: T }> => c.type === type);

describe("steps: loading, stalls, drift, resync, recovery", () => {
  it("restarts while loading when the schedule moved to another item, and fails on timeout", () => {
    const rig = new Rig({ ...FAR, loadTimeoutMs: 5_000 });
    rig.start([makeItem("t1", 0, 600_000)]);
    rig.send({ type: "timeline_loaded", now: t(2_000), items: parseScheduledTimeline([makeItem("other", 0, 600_000)]).items, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 2_000) });
    expect(rig.state.decks.A.slot?.item.itemId).toBe("other");
    rig.send({ type: "wake", now: t(6_999), randomUnit: 0.5 });
    expect(rig.state.transport.kind).toBe("loading");
    rig.send({ type: "wake", now: t(7_000), randomUnit: 0.5 });
    expect(rig.state.transport).toMatchObject({ kind: "recovering", code: "timeout" });
  });

  it("plays only once the deck is ready, from the schedule position at that moment", () => {
    const rig = new Rig(FAR);
    rig.start([makeItem("t1", 0, 600_000, { cueInMs: 100 })]);
    rig.send({ type: "clock_synced", now: t(4_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 4_000) });
    expect(of(rig.all, "play_deck")).toHaveLength(0);
    const ready = rig.ready("A", 4_000);
    expect(of(ready.commands, "play_deck")).toEqual([{ type: "play_deck", deck: "A", generation: gen(rig, "A"), positionMs: 4_100 }]);
    expect(rig.state.decks.A).toMatchObject({ commandedPlaying: true, lastAdvanceAtMono: 4_000, position: null });
  });

  it("flags a stall exactly at the threshold", () => {
    const rig = playing({ ...FAR, stallThresholdMs: 3_000 });
    rig.send({ type: "wake", now: t(4_199), randomUnit: 0.5 });
    expect(rig.state.transport.kind).toBe("playing");
    rig.send({ type: "wake", now: t(4_200), randomUnit: 0.5 });
    expect(rig.state.transport).toMatchObject({ kind: "recovering", code: "stall" });
  });

  it("waits to retry, then reloads at the retry time", () => {
    const rig = playing();
    rig.send({ type: "deck_error", now: t(2_000), deck: "A", generation: gen(rig, "A"), code: "network", randomUnit: 0.5 });
    rig.send({ type: "wake", now: t(2_999), randomUnit: 0.5 });
    expect(rig.state.transport.kind).toBe("recovering");
    const retry = rig.send({ type: "wake", now: t(3_000), randomUnit: 0.5 });
    expect(of(retry.commands, "load_deck")).toHaveLength(1);
    expect(rig.state.transport.kind).toBe("loading");
  });

  it("nudges the rate when slightly behind and seeks when far behind", () => {
    const rig = playing({ ...FAR, driftCheckIntervalMs: 1_000 });
    const g = gen(rig, "A");
    // The server clock says 11 000 ms into the item at mono 11 000; the deck reports 10 800 at that moment.
    // The check runs on the first event after the interval, so the report itself triggers it.
    rig.send({ type: "deck_progress", now: t(11_000), deck: "A", generation: g, mediaMs: mediaMs(10_800) });
    expect(of(rig.all, "set_deck_rate")).toEqual([{ type: "set_deck_rate", deck: "A", rate: 1.02 }]);
    expect(rig.state.decks.A.rate).toBe(1.02);
    expect(rig.state.lastDriftCheckMono).toBe(11_000);

    rig.send({ type: "wake", now: t(11_500), randomUnit: 0.5 });
    expect(of(rig.all, "set_deck_rate")).toHaveLength(1);

    rig.send({ type: "deck_progress", now: t(13_000), deck: "A", generation: g, mediaMs: mediaMs(5_000) });
    expect(of(rig.all, "seek_deck")).toEqual([{ type: "seek_deck", deck: "A", generation: g, positionMs: 13_000 }]);
    expect(rig.state.decks.A).toMatchObject({ lastSeekAtMono: 13_000, position: null, lastAdvanceAtMono: 13_000 });
  });

  it("skips the drift check when the last report is too old", () => {
    const rig = playing({ ...FAR, driftMaxSampleAgeMs: 1_500 });
    const g = gen(rig, "A");
    rig.send({ type: "deck_progress", now: t(2_000), deck: "A", generation: g, mediaMs: mediaMs(0) });
    rig.send({ type: "clock_synced", now: t(5_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 5_000) });
    const result = rig.send({ type: "wake", now: t(5_000), randomUnit: 0.5 });
    expect(of(result.commands, "seek_deck")).toHaveLength(0);
    expect(of(result.commands, "set_deck_rate")).toHaveLength(0);
  });

  it("asks for more timeline near the end, once per cooldown", () => {
    const rig = playing({ ...FAR, timelineRefreshLeadMs: 60_000, timelineRefreshCooldownMs: 10_000 }, [makeItem("t1", 0, 50_000)]);
    // The timeline was loaded at 1 000, so the cooldown holds the request back at first.
    expect(of(rig.all, "request_timeline_refresh")).toHaveLength(0);
    rig.send({ type: "wake", now: t(11_200), randomUnit: 0.5 });
    expect(of(rig.all, "request_timeline_refresh").map((c) => c.reason)).toEqual(["lookahead_low"]);
    rig.send({ type: "wake", now: t(15_000), randomUnit: 0.5 });
    expect(of(rig.all, "request_timeline_refresh")).toHaveLength(1);
    rig.send({ type: "wake", now: t(21_300), randomUnit: 0.5 });
    expect(of(rig.all, "request_timeline_refresh")).toHaveLength(2);
  });

  it("does not ask for timeline early, or when a next item is known", () => {
    const rig = playing({ ...FAR, timelineRefreshLeadMs: 10_000 }, [makeItem("t1", 0, 50_000)]);
    expect(of(rig.all, "request_timeline_refresh")).toHaveLength(0);
    const known = playing({ ...FAR, timelineRefreshLeadMs: 100_000 }, [makeItem("t1", 0, 50_000), makeItem("t2", 49_000, 50_000)]);
    expect(of(known.all, "request_timeline_refresh")).toHaveLength(0);
  });

  it("moves on to the next item at the end, and keeps the current one while the next deck is still loading", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1_000 }, [makeItem("t1", 0, 34_000), makeItem("t2", 30_000, 30_000)]);
    rig.send({ type: "clock_synced", now: t(31_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 31_000) });
    expect(rig.state.transport).toEqual({ kind: "playing", deck: "A" });
    expect(rig.state.decks.A.slot?.item.itemId).toBe("t1");
    expect(rig.state.decks.B.slot?.item.itemId).toBe("t2");
    rig.send({ type: "clock_synced", now: t(31_500), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 31_500) });
    const result = rig.send({ type: "wake", now: t(31_500), randomUnit: 0.5 });
    expect(of(result.commands, "load_deck")).toHaveLength(0);
    rig.send({ type: "clock_synced", now: t(60_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 60_000) });
    expect(rig.state.transport).toEqual({ kind: "idle" });
  });

  it("restarts when the schedule no longer contains the playing item", () => {
    const rig = playing({ ...FAR, timelineRefreshCooldownMs: 10_000 });
    rig.send({ type: "timeline_loaded", now: t(2_000), items: [], serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 2_000) });
    expect(rig.state.transport).toEqual({ kind: "idle" });
    expect(of(rig.last?.commands ?? [], "release_deck")).toHaveLength(1);
    expect(of(rig.last?.commands ?? [], "request_timeline_refresh")).toHaveLength(0);
    rig.send({ type: "wake", now: t(12_100), randomUnit: 0.5 });
    expect(of(rig.last?.commands ?? [], "request_timeline_refresh").map((c) => c.reason)).toEqual(["empty_timeline"]);
  });

  it("stopping releases both decks and cancels a scheduled fade", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, [makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)]);
    rig.ready("B", 1_300);
    const result = rig.send({ type: "user_pause", now: t(2_000) });
    expect(of(result.commands, "cancel_transition")).toEqual([{ type: "cancel_transition", toDeck: "B" }]);
    expect(of(result.commands, "pause_deck").map((c) => c.deck).sort()).toEqual(["A", "B"]);
    expect(of(result.commands, "release_deck").map((c) => c.deck).sort()).toEqual(["A", "B"]);
    expect(rig.state.decks.A.commandedPlaying).toBe(false);
    expect(rig.state.preloadFailure).toBeNull();
  });
});
