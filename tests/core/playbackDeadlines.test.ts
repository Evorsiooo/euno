import { describe, expect, it } from "vitest";
import {
  createPlaybackState,
  mediaMs,
  monoMs,
  parseScheduledTimeline,
  reducePlayback,
  utcMs,
  type PlaybackEvent,
  type PlaybackMachineConfig,
  type PlaybackState,
  type PlaybackTransition,
  type ScheduledTimelineItem,
} from "../../core";
import { makeItem, SERVER_OFFSET_MS } from "./support/playbackSim";

/** Config with every deadline pushed far away except the ones a test cares about. */
const FAR: PlaybackMachineConfig = {
  suspendGapMs: 1_000_000_000,
  driftCheckIntervalMs: 1_000_000_000,
  clockStaleAfterMs: 1_000_000_000,
  stallThresholdMs: 1_000_000_000,
  loadTimeoutMs: 1_000_000_000,
  timelineRefreshLeadMs: 0,
  preloadLeadMs: 0,
};

class Rig {
  state: PlaybackState = createPlaybackState({ channelId: "ch-1" });
  last: PlaybackTransition | null = null;
  constructor(private readonly config: PlaybackMachineConfig) {}
  send(event: PlaybackEvent): PlaybackTransition {
    this.last = reducePlayback(this.state, event, this.config);
    this.state = this.last.state;
    return this.last;
  }
  start(items: readonly ScheduledTimelineItem[], at = 1_000): void {
    this.send({ type: "user_play", now: monoMs(at) });
    this.send({ type: "audio_unlocked", now: monoMs(at) });
    this.send({ type: "timeline_loaded", now: monoMs(at), items: parseScheduledTimeline(items).items, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + at) });
  }
  ready(deck: "A" | "B", at: number): PlaybackTransition {
    const generation = this.state.decks[deck].slot?.generation ?? -1;
    return this.send({ type: "deck_ready", now: monoMs(at), deck, generation, durationMs: 100_000 });
  }
  wake(): number | null {
    return this.last?.nextWakeMono ?? null;
  }
}

describe("playback machine: next wake time", () => {
  it("is null with nothing to do, and only a held-back refresh when stopped", () => {
    const rig = new Rig(FAR);
    expect(rig.send({ type: "wake", now: monoMs(5), randomUnit: 0.5 }).nextWakeMono).toBeNull();
    rig.send({ type: "woke", now: monoMs(10), randomUnit: 0.5 });
    expect(rig.wake()).toBe(10 + 1_500);
  });

  it("waits for the load timeout while loading", () => {
    const rig = new Rig({ ...FAR, loadTimeoutMs: 15_000 });
    rig.start([makeItem("t1", 0, 600_000)]);
    expect(rig.state.transport.kind).toBe("loading");
    expect(rig.wake()).toBe(1_000 + 15_000);
  });

  it("waits for the stall limit first when that is nearest", () => {
    const rig = new Rig({ ...FAR, stallThresholdMs: 4_000 });
    rig.start([makeItem("t1", 0, 600_000)]);
    rig.ready("A", 1_200);
    expect(rig.state.transport.kind).toBe("playing");
    expect(rig.wake()).toBe(1_200 + 4_000);
  });

  it("waits for the end of the item when nothing else is due", () => {
    const rig = new Rig(FAR);
    rig.start([makeItem("t1", 0, 50_000)]);
    rig.ready("A", 1_200);
    expect(rig.wake()).toBe(50_000);
  });

  it("waits for the lookahead window when no next item is known", () => {
    const rig = new Rig({ ...FAR, timelineRefreshLeadMs: 20_000 });
    rig.start([makeItem("t1", 0, 50_000)]);
    rig.ready("A", 1_200);
    expect(rig.wake()).toBe(30_000);
  });

  it("waits for the preload window of the next item", () => {
    const rig = new Rig({ ...FAR, preloadLeadMs: 10_000 });
    rig.start([makeItem("t1", 0, 70_000), makeItem("t2", 60_000, 60_000)]);
    rig.ready("A", 1_200);
    expect(rig.wake()).toBe(50_000);
  });

  it("waits for the standby load timeout once the next item is loading", () => {
    const rig = new Rig({ ...FAR, preloadLeadMs: 100_000, loadTimeoutMs: 9_000 });
    rig.start([makeItem("t1", 0, 70_000), makeItem("t2", 60_000, 60_000)]);
    rig.ready("A", 1_200);
    expect(rig.state.decks.B.slot?.item.itemId).toBe("t2");
    expect(rig.wake()).toBe(1_200 + 9_000);
  });

  it("waits for the drift check interval while playing", () => {
    const rig = new Rig({ ...FAR, driftCheckIntervalMs: 1_000, suspendGapMs: 6_000 });
    rig.start([makeItem("t1", 0, 600_000)]);
    rig.ready("A", 1_200);
    const generation = rig.state.decks.A.slot?.generation ?? 0;
    rig.send({ type: "deck_progress", now: monoMs(1_700), deck: "A", generation, mediaMs: mediaMs(1_700) });
    rig.send({ type: "wake", now: monoMs(2_000), randomUnit: 0.5 });
    // Drift was last checked when the deck became ready (1200): the next check is 2200.
    expect(rig.wake()).toBe(2_200);
  });

  it("waits for the end of a scheduled fade", () => {
    const rig = new Rig({ ...FAR, preloadLeadMs: 100_000 });
    rig.start([makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)]);
    rig.ready("A", 1_200);
    rig.ready("B", 1_400);
    expect(rig.state.transport.kind).toBe("fading");
    expect(rig.wake()).toBe(64_000);
  });

  it("waits for the retry time while recovering", () => {
    const rig = new Rig(FAR);
    rig.start([makeItem("t1", 0, 600_000)]);
    const generation = rig.state.decks.A.slot?.generation ?? 0;
    rig.send({ type: "deck_error", now: monoMs(2_000), deck: "A", generation, code: "network", randomUnit: 0.5 });
    expect(rig.state.transport).toMatchObject({ kind: "recovering", retryAtMono: 3_000 });
    expect(rig.wake()).toBe(3_000);
  });

  it("is null when failed, and waits for the next item or a refresh when nothing is on air", () => {
    const failed = new Rig({ ...FAR, maxReconnectAttempts: 0 });
    failed.start([makeItem("t1", 0, 600_000)]);
    const generation = failed.state.decks.A.slot?.generation ?? 0;
    failed.send({ type: "deck_error", now: monoMs(2_000), deck: "A", generation, code: "network", randomUnit: 0.5 });
    expect(failed.state.transport.kind).toBe("failed");
    expect(failed.wake()).toBeNull();

    const future = new Rig(FAR);
    future.start([makeItem("later", 20_000, 5_000)]);
    expect(future.wake()).toBe(20_000);

    const empty = new Rig({ ...FAR, timelineRefreshCooldownMs: 7_000 });
    empty.start([]);
    expect(empty.wake()).toBe(1_000 + 7_000);
  });

  it("asks for a clock first, then waits for it to go stale", () => {
    const rig = new Rig({ ...FAR, clockStaleAfterMs: 50_000, timelineRefreshCooldownMs: 4_000 });
    rig.send({ type: "user_play", now: monoMs(1_000) });
    rig.send({ type: "audio_unlocked", now: monoMs(1_000) });
    expect(rig.wake()).toBe(1_000 + 4_000);
    rig.send({ type: "clock_synced", now: monoMs(2_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 2_000) });
    rig.send({ type: "timeline_loaded", now: monoMs(2_000), items: parseScheduledTimeline([makeItem("t1", 0, 600_000)]).items, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 2_000) });
    rig.ready("A", 2_200);
    expect(rig.wake()).toBe(2_000 + 50_000);
  });
});
