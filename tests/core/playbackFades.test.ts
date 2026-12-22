import { describe, expect, it } from "vitest";
import { monoMs, parseScheduledTimeline, utcMs, type PlaybackCommand, type PlaybackMachineConfig } from "../../core";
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

describe("failures during fades and preloads", () => {
  const twoTracks = [makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)];

  it("a failing incoming deck cancels the fade and keeps the outgoing one", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, twoTracks);
    rig.ready("B", 1_300);
    expect(rig.state.transport.kind).toBe("fading");
    const result = rig.send({ type: "deck_error", now: t(1_400), deck: "B", generation: gen(rig, "B"), code: "decode", randomUnit: 0.5 });
    expect(of(result.commands, "cancel_transition")).toEqual([{ type: "cancel_transition", toDeck: "B" }]);
    expect(rig.state.transport).toEqual({ kind: "playing", deck: "A" });
    // The machine tries the standby load again, because the failure count is below the limit.
    expect(rig.state.decks.B.slot?.item.itemId).toBe("t2");
    expect(rig.state.decks.B.slot?.generation).not.toBe(gen(rig, "A"));
    expect(rig.state.preloadFailure).toEqual({ itemId: "t2", count: 1 });
  });

  it("a failing outgoing deck hands over to the incoming one", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, twoTracks);
    rig.ready("B", 1_300);
    rig.send({ type: "clock_synced", now: t(62_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 62_000) });
    rig.send({ type: "deck_error", now: t(62_100), deck: "A", generation: gen(rig, "A"), code: "decode", randomUnit: 0.5 });
    expect(rig.state.transport).toEqual({ kind: "playing", deck: "B" });
    expect(rig.state.decks.A.slot).toBeNull();
  });

  it("an outgoing error before the fade starts is an ordinary failure with backoff", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, twoTracks);
    rig.ready("B", 1_300);
    const result = rig.send({ type: "deck_error", now: t(1_400), deck: "A", generation: gen(rig, "A"), code: "decode", randomUnit: 0.5 });
    expect(of(result.commands, "cancel_transition")).toEqual([{ type: "cancel_transition", toDeck: "B" }]);
    expect(rig.state.transport.kind).toBe("recovering");
    expect(of(result.commands, "load_deck")).toHaveLength(0);
  });

  it("watches the outgoing deck for stalls while a fade is only scheduled", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9, stallThresholdMs: 8_000 }, twoTracks);
    rig.ready("B", 1_300);
    expect(rig.state.transport.kind).toBe("fading");
    expect(rig.wake()).toBe(1_200 + 8_000);
    rig.send({ type: "wake", now: t(9_300), randomUnit: 0.5 });
    expect(rig.state.transport.kind).toBe("recovering");
  });

  it("counts standby failures per item and stops after the limit", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9, maxLoadAttempts: 2 }, twoTracks);
    rig.send({ type: "deck_error", now: t(1_300), deck: "B", generation: gen(rig, "B"), code: "network", randomUnit: 0.5 });
    expect(rig.state.preloadFailure).toEqual({ itemId: "t2", count: 1 });
    expect(rig.state.transport).toEqual({ kind: "playing", deck: "A" });
    rig.send({ type: "wake", now: t(1_400), randomUnit: 0.5 });
    expect(rig.state.decks.B.slot?.item.itemId).toBe("t2");
    rig.send({ type: "deck_error", now: t(1_500), deck: "B", generation: gen(rig, "B"), code: "network", randomUnit: 0.5 });
    expect(rig.state.preloadFailure).toEqual({ itemId: "t2", count: 2 });
    rig.send({ type: "wake", now: t(1_600), randomUnit: 0.5 });
    expect(rig.state.decks.B.slot).toBeNull();
  });

  it("an active-deck failure schedules a jittered retry and keeps the random number", () => {
    const rig = playing();
    rig.send({ type: "deck_error", now: t(2_000), deck: "A", generation: gen(rig, "A"), code: "cors", randomUnit: 1 });
    expect(rig.state.randomUnit).toBe(1);
    expect(rig.state.transport).toEqual({ kind: "recovering", retryAtMono: 2_000 + 1_250, code: "cors" });
  });

  it("reloads a stuck standby load, then gives up", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9, loadTimeoutMs: 5_000, maxLoadAttempts: 2 }, twoTracks);
    const first = gen(rig, "B");
    rig.send({ type: "wake", now: t(6_199), randomUnit: 0.5 });
    expect(gen(rig, "B")).toBe(first);
    rig.send({ type: "wake", now: t(6_200), randomUnit: 0.5 });
    expect(gen(rig, "B")).toBeGreaterThan(first);
    expect(rig.state.preloadFailure).toEqual({ itemId: "t2", count: 1 });
    rig.send({ type: "wake", now: t(11_200), randomUnit: 0.5 });
    expect(rig.state.decks.B.slot).toBeNull();
    expect(rig.state.preloadFailure).toEqual({ itemId: "t2", count: 2 });
  });
});

describe("fades", () => {
  it("schedules with loudness gains, cue-in and the planned overlap", () => {
    const rig = new Rig({ ...FAR, preloadLeadMs: 1e9 });
    rig.start([makeItem("t1", 0, 64_000, { integratedLufs: -20 }), makeItem("t2", 60_000, 60_000, { cueInMs: 3_000, integratedLufs: -10 })]);
    rig.ready("A", 1_200);
    const result = rig.ready("B", 1_300);
    expect(of(result.commands, "schedule_transition")).toEqual([
      {
        type: "schedule_transition",
        fromDeck: "A",
        toDeck: "B",
        toGeneration: gen(rig, "B"),
        startsAtUtcMs: SERVER_OFFSET_MS + 60_000,
        fadeMs: 4_000,
        curve: "equal_power",
        fromGain: Math.pow(10, 6 / 20),
        toGain: Math.pow(10, -4 / 20),
        toStartPositionMs: 3_000,
      },
    ]);
    expect(rig.state.decks.B.commandedPlaying).toBe(true);
    expect(rig.state.transport).toMatchObject({ kind: "fading", startsAtUtcMs: SERVER_OFFSET_MS + 60_000, endsAtUtcMs: SERVER_OFFSET_MS + 64_000 });
  });

  it("cuts at the current position when the incoming deck is late, and within tolerance still fades", () => {
    const late = new Rig({ ...FAR, preloadLeadMs: 1e9, lateFadeToleranceMs: 250 });
    late.start([makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000, { cueInMs: 1_000 })]);
    late.ready("A", 1_200);
    late.send({ type: "clock_synced", now: t(60_500), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 60_500) });
    const cut = late.ready("B", 60_500);
    const command = of(cut.commands, "schedule_transition")[0];
    expect(command).toMatchObject({ fadeMs: 0, curve: "hard_cut", startsAtUtcMs: SERVER_OFFSET_MS + 60_500, toStartPositionMs: 1_500 });
    // A zero-length fade is over as soon as it starts.
    expect(late.state.transport).toEqual({ kind: "playing", deck: "B" });
    expect(of(cut.commands, "release_deck")).toEqual([{ type: "release_deck", deck: "A" }]);

    const ok = new Rig({ ...FAR, preloadLeadMs: 1e9, lateFadeToleranceMs: 250 });
    ok.start([makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)]);
    ok.ready("A", 1_200);
    ok.send({ type: "clock_synced", now: t(60_250), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 60_250) });
    expect(of(ok.ready("B", 60_250).commands, "schedule_transition")[0]).toMatchObject({ fadeMs: 4_000, startsAtUtcMs: SERVER_OFFSET_MS + 60_000 });
  });

  it("completes at the end: releases the outgoing deck and keeps playing the incoming one", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, [makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)]);
    rig.ready("B", 1_300);
    const early = rig.send({ type: "wake", now: t(63_999), randomUnit: 0.5 });
    expect(rig.state.transport.kind).toBe("fading");
    expect(of(early.commands, "release_deck")).toHaveLength(0);
    const done = rig.send({ type: "wake", now: t(64_000), randomUnit: 0.5 });
    expect(rig.state.transport).toEqual({ kind: "playing", deck: "B" });
    expect(of(done.commands, "release_deck")).toEqual([{ type: "release_deck", deck: "A" }]);
    expect(rig.state.decks.B.lastAdvanceAtMono).toBe(64_000);
    expect(rig.state.decks.A.slot).toBeNull();
  });

  it("cancels a scheduled fade when the schedule no longer has that next item", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, [makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)]);
    rig.ready("B", 1_300);
    const replaced = parseScheduledTimeline([makeItem("t1", 0, 64_000), makeItem("t3", 60_000, 60_000)]).items;
    const result = rig.send({ type: "timeline_loaded", now: t(2_000), items: replaced, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 2_000) });
    expect(of(result.commands, "cancel_transition")).toEqual([{ type: "cancel_transition", toDeck: "B" }]);
    expect(rig.state.transport).toEqual({ kind: "playing", deck: "A" });
    expect(of(result.commands, "load_deck")[0]?.item.itemId).toBe("t3");
  });

  it("drops a stale preload when the next item changes before its window opens", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 100_000 }, [makeItem("t1", 0, 600_000), makeItem("t2", 500_000, 60_000)]);
    expect(rig.state.decks.B.slot).toBeNull();
    const rig2 = playing({ ...FAR, preloadLeadMs: 1e9 }, [makeItem("t1", 0, 600_000), makeItem("t2", 500_000, 60_000)]);
    expect(rig2.state.decks.B.slot?.item.itemId).toBe("t2");
    const far = { ...FAR, preloadLeadMs: 10_000 };
    const rig3 = new Rig(far);
    rig3.start([makeItem("t1", 0, 600_000), makeItem("t2", 500_000, 60_000)]);
    rig3.ready("A", 1_200);
    rig3.send({ type: "timeline_loaded", now: t(1_300), items: parseScheduledTimeline([makeItem("t1", 0, 600_000)]).items, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 1_300) });
    expect(rig3.state.decks.B.slot).toBeNull();
  });
});

describe("a schedule that changes under a planned fade", () => {
  it("drops the fade and uses the shortened end of the item on air", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, [makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)]);
    rig.ready("B", 1_300);
    expect(rig.state.transport.kind).toBe("fading");
    const { items } = parseScheduledTimeline([makeItem("t1", 0, 14_000), makeItem("t2b", 10_000, 60_000)]);
    const result = rig.send({ type: "timeline_loaded", now: t(1_400), items, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 1_400) });
    expect(of(result.commands, "cancel_transition")).toEqual([{ type: "cancel_transition", toDeck: "B" }]);
    expect(rig.state.decks.B.slot?.item.itemId).toBe("t2b");
    const ready = rig.ready("B", 1_500);
    expect(of(ready.commands, "schedule_transition")[0]).toMatchObject({ startsAtUtcMs: SERVER_OFFSET_MS + 10_000 });
    expect(of(ready.commands, "schedule_transition")[0]!.fadeMs).toBeLessThanOrEqual(4_000);
  });
});
