import { describe, expect, it } from "vitest";
import {
  computeReconnectDelayMs,
  createInitialPlaybackState,
  reducePlaybackState,
  type ScheduledTimelineItem,
} from "../../core";

function makeItem(id: string, startUtcMs: number, durationMs = 30_000): ScheduledTimelineItem {
  return {
    channelId: "ch-1",
    itemId: id,
    trackId: `tr-${id}`,
    mediaUrl: `https://cdn.example/${id}.opus`,
    startUtcMs,
    durationMs,
    trimStartMs: 100,
    cueInMs: 100,
    cueOutMs: 100 + durationMs,
    integratedLufs: -14,
    isJingle: false,
  };
}

describe("core/playback/dualDeckMachine — reconnect & initialization", () => {
  it("computes bounded jittered exponential backoff and rejects invalid inputs", () => {
    expect(() => computeReconnectDelayMs(-1, 0.5)).toThrow("attempt must be non-negative");
    expect(() => computeReconnectDelayMs(Number.NaN, 0.5)).toThrow("attempt must be a finite");
    expect(() => computeReconnectDelayMs(0, -0.01)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, 1.01)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, Number.NaN)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, 0.5, { baseDelayMs: Number.NaN })).toThrow(
      "baseDelayMs must be a finite",
    );
    expect(() => computeReconnectDelayMs(0, 0.5, { maxDelayMs: Number.NaN })).toThrow(
      "maxDelayMs must be a finite",
    );
    expect(() => computeReconnectDelayMs(0, 0.5, { jitterRatio: 0.6 })).toThrow("jitterRatio must be in [0, 0.5]");
    expect(() => computeReconnectDelayMs(0, 0.5, { jitterRatio: -0.01 })).toThrow("jitterRatio must be in [0, 0.5]");
    expect(() => computeReconnectDelayMs(0, 0.5, { jitterRatio: Number.NaN })).toThrow("jitterRatio must be in [0, 0.5]");

    expect(computeReconnectDelayMs(0, 0.5, { baseDelayMs: 1_000 })).toBe(1_000);
    expect(computeReconnectDelayMs(1, 1.0, { baseDelayMs: 1_000, jitterRatio: 0.5 })).toBe(3_000);
    expect(computeReconnectDelayMs(2, 0.0, { baseDelayMs: 1_000, jitterRatio: 0.25 })).toBe(3_000);
    expect(computeReconnectDelayMs(2, 1.0, { baseDelayMs: 1_000, jitterRatio: 0.25 })).toBe(5_000);
    expect(computeReconnectDelayMs(10, 1.0, { baseDelayMs: 1_000, maxDelayMs: 30_000 })).toBe(30_000);
    expect(computeReconnectDelayMs(0, 0.0, { baseDelayMs: 1_000, jitterRatio: 0.25 })).toBe(1_000);
  });

  it("validates channelId and initializes dual decks with full defaults", () => {
    expect(() => createInitialPlaybackState({ channelId: "   " })).toThrow("channelId must be non-empty");
    const std = createInitialPlaybackState({ channelId: "ch-std" });
    expect(std.engineProfile).toBe("standard");
    expect(std.userWantsPlay).toBe(false);
    expect(std.timeline).toEqual([]);
    expect(std.decks.A.deckId).toBe("A");
    expect(std.decks.B.deckId).toBe("B");
    expect(std.decks.A.ready).toBe(false);
    expect(std.decks.A.playing).toBe(false);
    expect(std.decks.B.ready).toBe(false);
    expect(std.decks.B.playing).toBe(false);

    const s = createInitialPlaybackState({ channelId: "ch-1", engineProfile: "webkit" });
    expect(s.status).toBe("idle");
    expect(s.activeDeck).toBe("A");
    expect(s.standbyDeck).toBe("B");
    expect(s.decks.A.gain).toBe(1);
    expect(s.decks.B.gain).toBe(0);
    expect(s.engineProfile).toBe("webkit");
  });
});

describe("core/playback/dualDeckMachine — lifecycle, crossfade, drift, lookahead", () => {
  it("handles user-gesture unlock, timeline sorting, preload boundaries, crossfade, and end advance", () => {
    const [t1, t2, t3] = [makeItem("i1", 100_000), makeItem("i2", 130_000), makeItem("i3", 160_000)];
    let step = reducePlaybackState(createInitialPlaybackState({ channelId: "ch-1" }), {
      type: "gesture_unlock",
      nowMonoMs: 100,
    });
    expect(step.state.status).toBe("unlocking");
    expect(step.commands).toEqual([{ type: "unlock_audio" }]);

    // Pre-unlock timeline load stores timeline without starting playback.
    step = reducePlaybackState(step.state, {
      type: "load_timeline",
      items: [t2, t1],
      serverNowUtcMs: 105_000,
      nowMonoMs: 110,
    });
    expect(step.commands).toEqual([]);
    expect(step.state.timeline.map((i) => i.itemId)).toEqual(["i1", "i2"]);

    // audio_unlocked with known serverNowUtcMs immediately starts active timeline sync.
    step = reducePlaybackState(step.state, { type: "audio_unlocked", nowMonoMs: 120 });
    expect(step.state.status).toBe("buffering");
    expect(step.state.currentItemId).toBe("i1");
    expect(step.state.decks.A.ready).toBe(false);
    expect(step.state.decks.A.playing).toBe(false);
    expect(step.commands).toEqual([
      { type: "load_deck", deckId: "A", item: t1, startPositionMs: 5_100 },
      { type: "set_deck_gain", deckId: "A", gain: 1 },
    ]);
    expect(reducePlaybackState(step.state, { type: "gesture_unlock", nowMonoMs: 125 }).commands).toEqual([]);

    // Re-loading timeline with same active item is a no-op; wrong deck_ready is ignored.
    expect(
      reducePlaybackState(step.state, {
        type: "load_timeline",
        items: [t1, t2],
        serverNowUtcMs: 105_100,
        nowMonoMs: 130,
      }).commands,
    ).toEqual([]);
    expect(
      reducePlaybackState(step.state, {
        type: "deck_ready",
        deckId: "A",
        itemId: "wrong",
        durationMs: 30_000,
        nowMonoMs: 160,
      }).commands,
    ).toEqual([]);

    step = reducePlaybackState(step.state, {
      type: "deck_ready",
      deckId: "A",
      itemId: "i1",
      durationMs: 30_000,
      nowMonoMs: 180,
    });
    expect(step.state.status).toBe("playing");
    expect(step.state.decks.A.ready).toBe(true);
    expect(step.state.decks.A.playing).toBe(true);
    expect(step.commands).toEqual([{ type: "play_deck", deckId: "A", itemId: "i1", startPositionMs: 5_100 }]);

    // Tick at remainingMs = 12_001 (> default preloadLeadMs 12_000) does NOT preload.
    step = reducePlaybackState(step.state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 18_099,
      nowMonoMs: 5_000,
    });
    step = reducePlaybackState(step.state, { type: "tick", nowMonoMs: 5_100, serverNowUtcMs: 117_999, randomUnit: 0.5 });
    expect(step.state.preloadedItemId).toBeNull();
    expect(step.commands).toEqual([]);

    // Tick at exact remainingMs = 12_000 preloads i2 onto standby deck B (ready=false, playing=false, gain=0).
    step = reducePlaybackState(step.state, { type: "tick", nowMonoMs: 5_200, serverNowUtcMs: 118_000, randomUnit: 0.5 });
    expect(step.state.preloadedItemId).toBe("i2");
    expect(step.state.decks.B.ready).toBe(false);
    expect(step.state.decks.B.playing).toBe(false);
    expect(step.commands).toEqual([
      { type: "load_deck", deckId: "B", item: t2, startPositionMs: 100 },
      { type: "set_deck_gain", deckId: "B", gain: 0 },
    ]);

    // deck_ready on standby deck B marks ready without starting playback; tick at remainingMs = 2_501 does NOT transition.
    step = reducePlaybackState(step.state, {
      type: "deck_ready",
      deckId: "B",
      itemId: "i2",
      durationMs: 30_000,
      nowMonoMs: 6_000,
    });
    expect(step.state.decks.B.ready).toBe(true);
    expect(step.state.decks.B.playing).toBe(false);
    expect(step.commands).toEqual([]);

    step = reducePlaybackState(step.state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 27_599,
      nowMonoMs: 10_000,
    });
    step = reducePlaybackState(step.state, { type: "tick", nowMonoMs: 10_100, serverNowUtcMs: 127_499, randomUnit: 0.5 });
    expect(step.state.status).toBe("playing");
    expect(step.commands).toEqual([]);

    // Tick at exact remainingMs = 2_500 starts crossfade; next tick while crossfading at remainingMs=0 does not interrupt.
    step = reducePlaybackState(step.state, { type: "tick", nowMonoMs: 10_200, serverNowUtcMs: 127_500, randomUnit: 0.5 });
    expect(step.state.status).toBe("crossfading");
    expect(step.state.transitionTargetItemId).toBe("i2");
    expect(step.commands).toEqual([
      {
        type: "schedule_transition",
        fromDeck: "A",
        toDeck: "B",
        targetItemId: "i2",
        startsAtUtcMs: 130_000,
        durationMs: 2_500,
      },
      { type: "play_deck", deckId: "B", itemId: "i2", startPositionMs: 100 },
    ]);
    expect(
      reducePlaybackState(step.state, { type: "tick", nowMonoMs: 12_700, serverNowUtcMs: 130_000, randomUnit: 0.5 })
        .commands,
    ).toEqual([]);

    // transition_completed swaps activeDeck to B and pauses A.
    step = reducePlaybackState(step.state, {
      type: "transition_completed",
      activeDeck: "B",
      itemId: "i2",
      nowMonoMs: 12_800,
    });
    expect(step.state.activeDeck).toBe("B");
    expect(step.state.standbyDeck).toBe("A");
    expect(step.state.status).toBe("playing");
    expect(step.state.decks.B.gain).toBe(1);
    expect(step.state.decks.B.playing).toBe(true);
    expect(step.state.decks.A.gain).toBe(0);
    expect(step.state.decks.A.playing).toBe(false);
    expect(step.commands).toEqual([
      { type: "set_deck_gain", deckId: "B", gain: 1 },
      { type: "set_deck_gain", deckId: "A", gain: 0 },
      { type: "pause_deck", deckId: "A" },
    ]);

    // Lookahead when lastRefreshRequestedMonoMs === null (upcoming === null, remainingMs === 30_000).
    const nullRefresh = reducePlaybackState(step.state, {
      type: "tick",
      nowMonoMs: 12_900,
      serverNowUtcMs: 130_000,
      randomUnit: 0.5,
    });
    expect(nullRefresh.commands).toEqual([
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "lookahead_low" },
    ]);

    // End advancement when remainingMs === 0 and not crossfading.
    step = reducePlaybackState(nullRefresh.state, {
      type: "load_timeline",
      items: [t1, t2, t3],
      serverNowUtcMs: 159_999,
      nowMonoMs: 15_000,
    });
    step = reducePlaybackState(step.state, { type: "tick", nowMonoMs: 15_100, serverNowUtcMs: 160_000, randomUnit: 0.5 });
    expect(step.state.currentItemId).toBe("i3");
    expect(step.state.status).toBe("buffering");
  });
});
