import { describe, expect, it } from "vitest";
import { createInitialPlaybackState, reducePlaybackState, type PlaybackEvent, type PlaybackState, type ScheduledTimelineItem } from "../../core";

function makeItem(id: string, startUtcMs: number, durationMs = 50_000): ScheduledTimelineItem {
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

function applyAll(initial: PlaybackState, events: readonly PlaybackEvent[]): PlaybackState {
  return events.reduce((s, e) => reducePlaybackState(s, e).state, initial);
}

describe("core/playback/dualDeckMachine — drift servo, lookahead cooldown, timeline replacement", () => {
  it("handles drift servo rate_nudge/seek, lookahead_low cooldown, short fade clamp, and timeline replacement", () => {
    const t1 = makeItem("i1", 100_000, 50_000);
    const shortNext = makeItem("i2", 150_000, 1_000);
    let state = applyAll(createInitialPlaybackState({ channelId: "ch-1" }), [
      { type: "gesture_unlock", nowMonoMs: 0 },
      { type: "audio_unlocked", nowMonoMs: 10 },
      { type: "load_timeline", items: [t1], serverNowUtcMs: 105_000, nowMonoMs: 20 },
      { type: "deck_ready", deckId: "A", itemId: "i1", durationMs: 50_000, nowMonoMs: 30 },
    ]);

    // Soft drift -> emits set_deck_rate; identical tick skips duplicate rate command.
    state = reducePlaybackState(state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 10_000,
      nowMonoMs: 5_000,
    }).state;
    const nudged = reducePlaybackState(state, {
      type: "tick",
      nowMonoMs: 5_050,
      serverNowUtcMs: 110_050,
      randomUnit: 0.5,
    });
    expect(nudged.commands.some((c) => c.type === "set_deck_rate")).toBe(true);
    expect(nudged.state.decks.A.playbackRate).toBeGreaterThan(1);

    const noDupNudge = reducePlaybackState(nudged.state, {
      type: "tick",
      nowMonoMs: 5_050,
      serverNowUtcMs: 110_050,
      randomUnit: 0.5,
    });
    expect(noDupNudge.commands.some((c) => c.type === "set_deck_rate")).toBe(false);

    // Hard drift -> emits seek_deck and updates mediaPositionMs / lastSeekAtMonoMs.
    const seeked = reducePlaybackState(nudged.state, {
      type: "tick",
      nowMonoMs: 5_100,
      serverNowUtcMs: 115_000,
      randomUnit: 0.5,
    });
    expect(seeked.commands).toEqual([{ type: "seek_deck", deckId: "A", positionMs: 15_100 }]);
    expect(seeked.state.decks.A.lastSeekAtMonoMs).toBe(5_100);
    expect(seeked.state.decks.A.mediaPositionMs).toBe(15_100);

    // Syncing resets playbackRate to 1; remainingMs=30_001 emits nothing; audio_unlocked set lastRefreshRequestedMonoMs=10.
    const syncedAt20k = reducePlaybackState(seeked.state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 20_099,
      nowMonoMs: 5_150,
    }).state;
    const resetRate = reducePlaybackState(syncedAt20k, {
      type: "tick",
      nowMonoMs: 5_200,
      serverNowUtcMs: 119_999,
      randomUnit: 0.5,
    });
    expect(resetRate.commands).toEqual([{ type: "set_deck_rate", deckId: "A", rate: 1 }]);

    const beforeLead = reducePlaybackState(resetRate.state, {
      type: "tick",
      nowMonoMs: 5_200,
      serverNowUtcMs: 119_999,
      randomUnit: 0.5,
    });
    expect(beforeLead.commands).toEqual([]);

    // Cooldown from lastRefreshRequestedMonoMs=10: at 10_009 (9_999 < 10_000) blocked; at 10_010 emits lookahead_low.
    let prog = reducePlaybackState(beforeLead.state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 20_100,
      nowMonoMs: 10_000,
    }).state;
    const beforeCooldown = reducePlaybackState(prog, {
      type: "tick",
      nowMonoMs: 10_009,
      serverNowUtcMs: 120_000,
      randomUnit: 0.5,
    });
    expect(beforeCooldown.commands).toEqual([]);

    const atLead = reducePlaybackState(beforeCooldown.state, {
      type: "tick",
      nowMonoMs: 10_010,
      serverNowUtcMs: 120_000,
      randomUnit: 0.5,
    });
    expect(atLead.commands).toEqual([
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "lookahead_low" },
    ]);
    expect(atLead.state.lastRefreshRequestedMonoMs).toBe(10_010);

    // Within cooldown (20_009 - 10_010 = 9_999) -> no refresh; at 20_010 -> refreshes again.
    prog = reducePlaybackState(atLead.state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 20_200,
      nowMonoMs: 15_000,
    }).state;
    const cooled = reducePlaybackState(prog, {
      type: "tick",
      nowMonoMs: 20_009,
      serverNowUtcMs: 120_100,
      randomUnit: 0.5,
    });
    expect(cooled.commands).toEqual([]);
    const refreshedAgain = reducePlaybackState(cooled.state, {
      type: "tick",
      nowMonoMs: 20_010,
      serverNowUtcMs: 120_100,
      randomUnit: 0.5,
    });
    expect(refreshedAgain.commands).toEqual([
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "lookahead_low" },
    ]);

    // If preloadedItemId doesn't match upcoming item (preloadLeadMs < transitionDurationMs) or transitionTargetItemId already matches, transition is NOT started.
    let withShort = reducePlaybackState(refreshedAgain.state, {
      type: "load_timeline",
      items: [t1, shortNext],
      serverNowUtcMs: 147_400,
      nowMonoMs: 20_100,
    }).state;
    withShort = reducePlaybackState(withShort, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 47_500,
      nowMonoMs: 20_150,
    }).state;
    const unpreloadedTransition = reducePlaybackState(
      withShort,
      { type: "tick", nowMonoMs: 20_200, serverNowUtcMs: 148_000, randomUnit: 0.5 },
      { preloadLeadMs: 1_000, transitionDurationMs: 2_500 },
    );
    expect(unpreloadedTransition.commands.some((c) => c.type === "schedule_transition")).toBe(false);

    // Preload shortNext, verify duplicate transitionTargetItemId guard, then start transition -> durationMs clamped to 1_000.
    const preloadedShort = reducePlaybackState(withShort, {
      type: "tick",
      nowMonoMs: 20_300,
      serverNowUtcMs: 147_400,
      randomUnit: 0.5,
    }).state;
    const dupTargetTransition = reducePlaybackState(
      { ...preloadedShort, transitionTargetItemId: "i2" },
      { type: "tick", nowMonoMs: 20_320, serverNowUtcMs: 148_000, randomUnit: 0.5 },
    );
    expect(dupTargetTransition.commands.some((c) => c.type === "schedule_transition")).toBe(false);
    const syncedShort = reducePlaybackState(preloadedShort, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 48_100,
      nowMonoMs: 20_350,
    }).state;
    const shortFade = reducePlaybackState(syncedShort, {
      type: "tick",
      nowMonoMs: 20_400,
      serverNowUtcMs: 148_000,
      randomUnit: 0.5,
    });
    expect(shortFade.commands[0]).toEqual({
      type: "schedule_transition",
      fromDeck: "A",
      toDeck: "B",
      targetItemId: "i2",
      startsAtUtcMs: 150_000,
      durationMs: 1_000,
    });

    // transition_started explicit event + transition_completed to deck A when mode=live preserves live_override.
    const explicitTrans = reducePlaybackState(shortFade.state, {
      type: "transition_started",
      fromDeck: "A",
      toDeck: "B",
      targetItemId: "i2",
      nowMonoMs: 20_450,
    });
    expect(explicitTrans.state.status).toBe("crossfading");
    expect(explicitTrans.state.transitionTargetItemId).toBe("i2");
    expect(explicitTrans.state.transitionStartedAtMonoMs).toBe(20_450);
    expect(explicitTrans.commands).toEqual([]);

    const backToA = reducePlaybackState(
      { ...explicitTrans.state, mode: "live" },
      { type: "transition_completed", activeDeck: "A", itemId: "i1", nowMonoMs: 20_500 },
    );
    expect(backToA.state.status).toBe("live_override");
    expect(backToA.state.activeDeck).toBe("A");
    expect(backToA.state.standbyDeck).toBe("B");
    expect(backToA.state.transitionStartedAtMonoMs).toBeNull();
    expect(backToA.commands).toEqual([
      { type: "set_deck_gain", deckId: "A", gain: 1 },
      { type: "set_deck_gain", deckId: "B", gain: 0 },
      { type: "pause_deck", deckId: "B" },
    ]);

    // Timeline replacement removing currentItemId triggers startActiveTimelineSync; gap triggers empty_timeline.
    const orphaned = { ...shortFade.state, status: "playing" as const, timeline: [] };
    const resynced = reducePlaybackState(orphaned, {
      type: "tick",
      nowMonoMs: 21_000,
      serverNowUtcMs: 200_000,
      randomUnit: 0.5,
    });
    expect(resynced.state.status).toBe("buffering");
    expect(resynced.commands).toEqual([
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "empty_timeline" },
    ]);
  });

  it("recovers deterministically from dropped transition_completed or crossfade deck stalls", () => {
    const t1 = makeItem("i1", 100_000, 30_000);
    const t2 = makeItem("i2", 130_000, 30_000);
    const state = applyAll(createInitialPlaybackState({ channelId: "ch-1" }), [
      { type: "gesture_unlock", nowMonoMs: 0 },
      { type: "audio_unlocked", nowMonoMs: 10 },
      { type: "load_timeline", items: [t1, t2], serverNowUtcMs: 120_000, nowMonoMs: 20 },
      { type: "deck_ready", deckId: "A", itemId: "i1", durationMs: 30_000, nowMonoMs: 30 },
      { type: "tick", nowMonoMs: 40, serverNowUtcMs: 120_000, randomUnit: 0.5 },
      { type: "deck_ready", deckId: "B", itemId: "i2", durationMs: 30_000, nowMonoMs: 50 },
      { type: "deck_progress", deckId: "A", itemId: "i1", mediaPositionMs: 27_600, nowMonoMs: 7_500 },
      { type: "tick", nowMonoMs: 7_600, serverNowUtcMs: 127_500, randomUnit: 0.5 },
    ]);
    expect(state.status).toBe("crossfading");
    expect(state.transitionStartedAtMonoMs).toBe(7_600);

    // 1ms before default timeout (2_500 + 4_000 = 6_500 -> 14_100): stays crossfading.
    const beforeTimeout = reducePlaybackState(state, {
      type: "tick",
      nowMonoMs: 14_099,
      serverNowUtcMs: 133_999,
      randomUnit: 0.5,
    });
    expect(beforeTimeout.state.status).toBe("crossfading");
    expect(beforeTimeout.commands).toEqual([]);

    // Exact default timeout (14_100) with ready incoming deck B completes transition cleanly.
    const autoCompleted = reducePlaybackState(beforeTimeout.state, {
      type: "tick",
      nowMonoMs: 14_100,
      serverNowUtcMs: 134_000,
      randomUnit: 0.5,
    });
    expect(autoCompleted.state.status).toBe("playing");
    expect(autoCompleted.state.activeDeck).toBe("B");
    expect(autoCompleted.state.currentItemId).toBe("i2");
    expect(autoCompleted.state.transitionStartedAtMonoMs).toBeNull();
    expect(autoCompleted.state.transitionTargetItemId).toBeNull();
    expect(autoCompleted.commands).toEqual([
      { type: "set_deck_gain", deckId: "B", gain: 1 },
      { type: "set_deck_gain", deckId: "A", gain: 0 },
      { type: "pause_deck", deckId: "A" },
    ]);

    // Custom crossfadeStallGraceMs when incoming deck is NOT ready/playing enters stalled -> reconnecting.
    const notReadyCrossfade: PlaybackState = {
      ...state,
      decks: { ...state.decks, B: { ...state.decks.B, ready: false, playing: false } },
    };
    const stalledOnUnready = reducePlaybackState(
      notReadyCrossfade,
      { type: "tick", nowMonoMs: 11_100, serverNowUtcMs: 131_000, randomUnit: 0.5 },
      { crossfadeStallGraceMs: 1_000 },
    );
    expect(stalledOnUnready.state.status).toBe("stalled");
    expect(stalledOnUnready.state.stallStartedMonoMs).toBe(11_100);
    expect(stalledOnUnready.state.transitionStartedAtMonoMs).toBeNull();
    const reconAfterStall = reducePlaybackState(stalledOnUnready.state, {
      type: "tick",
      nowMonoMs: 11_200,
      serverNowUtcMs: 131_100,
      randomUnit: 0.5,
    });
    expect(reconAfterStall.state.status).toBe("reconnecting");

    // Incoming stall (ready=true, no progress for stallThresholdMs) forces stalled rather than completing.
    const incomingStalled = reducePlaybackState(
      state,
      { type: "tick", nowMonoMs: 10_600, serverNowUtcMs: 130_500, randomUnit: 0.5 },
      { stallThresholdMs: 3_000, crossfadeStallGraceMs: 10_000 },
    );
    expect(incomingStalled.state.status).toBe("stalled");

    // Outgoing stall while incoming is advancing completes transition to incoming deck B.
    const bAdvancing = reducePlaybackState(state, {
      type: "deck_progress",
      deckId: "B",
      itemId: "i2",
      mediaPositionMs: 2_000,
      nowMonoMs: 10_000,
    }).state;
    const outgoingStalled = reducePlaybackState(
      bAdvancing,
      { type: "tick", nowMonoMs: 10_500, serverNowUtcMs: 130_400, randomUnit: 0.5 },
      { stallThresholdMs: 3_000, crossfadeStallGraceMs: 10_000 },
    );
    expect(outgoingStalled.state.status).toBe("playing");
    expect(outgoingStalled.state.activeDeck).toBe("B");
  });
});
