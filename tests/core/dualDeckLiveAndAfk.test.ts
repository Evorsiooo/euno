import { describe, expect, it } from "vitest";
import {
  createInitialPlaybackState,
  reducePlaybackState,
  type PlaybackEvent,
  type PlaybackState,
  type ScheduledTimelineItem,
} from "../../core";

function makeItem(id: string, startUtcMs: number, durationMs = 60_000): ScheduledTimelineItem {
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

describe("core/playback/dualDeckMachine — live_override & AFK edge paths", () => {
  it("handles live_override, user_pause, user_play, and afk_pause/afk_resume edge paths", () => {
    const t1 = makeItem("i1", 100_000, 60_000);
    const state = applyAll(createInitialPlaybackState({ channelId: "ch-1" }), [
      { type: "gesture_unlock", nowMonoMs: 0 },
      { type: "audio_unlocked", nowMonoMs: 10 },
      { type: "load_timeline", items: [t1], serverNowUtcMs: 105_000, nowMonoMs: 20 },
      { type: "deck_ready", deckId: "A", itemId: "i1", durationMs: 60_000, nowMonoMs: 30 },
    ]);

    const live = reducePlaybackState(state, { type: "enter_live_override", nowMonoMs: 500 });
    expect(live.state.mode).toBe("live");
    expect(live.state.status).toBe("live_override");
    expect(live.commands).toEqual([
      { type: "pause_deck", deckId: "A" },
      { type: "pause_deck", deckId: "B" },
    ]);

    // audio_unlocked, user_play, deck_error, and tick while in live mode.
    expect(reducePlaybackState(live.state, { type: "audio_unlocked", nowMonoMs: 510 }).state.status).toBe(
      "live_override",
    );
    expect(reducePlaybackState(live.state, { type: "user_play", nowMonoMs: 520 }).state.status).toBe("live_override");
    expect(
      reducePlaybackState(live.state, {
        type: "deck_error",
        deckId: "A",
        itemId: "i1",
        code: "x",
        nowMonoMs: 530,
        randomUnit: 0.5,
      }).commands,
    ).toEqual([]);
    expect(
      reducePlaybackState(live.state, { type: "tick", nowMonoMs: 540, serverNowUtcMs: 106_000, randomUnit: 0.5 })
        .commands,
    ).toEqual([]);

    // user_pause while live preserves live_override status and sets userWantsPlay = false.
    const pausedLive = reducePlaybackState(live.state, { type: "user_pause", nowMonoMs: 600 });
    expect(pausedLive.state.status).toBe("live_override");
    expect(pausedLive.state.userWantsPlay).toBe(false);

    // Exiting live override when userWantsPlay === false transitions to idle with live_exit refresh.
    const exitPaused = reducePlaybackState(pausedLive.state, {
      type: "exit_live_override",
      serverNowUtcMs: 107_000,
      nowMonoMs: 700,
    });
    expect(exitPaused.state.mode).toBe("auto-dj");
    expect(exitPaused.state.status).toBe("idle");
    expect(exitPaused.commands).toEqual([
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "live_exit" },
    ]);

    // Exiting live override with active timeline and userWantsPlay=true prepends live_exit and loads deck.
    const exitedActive = reducePlaybackState(live.state, {
      type: "exit_live_override",
      serverNowUtcMs: 110_000,
      nowMonoMs: 1_000,
    });
    expect(exitedActive.state.status).toBe("buffering");
    expect(exitedActive.commands.map((c) => c.type)).toEqual([
      "request_timeline_refresh",
      "load_deck",
      "set_deck_gain",
    ]);

    // Exiting live override with empty timeline emits single empty_timeline refresh (not duplicated live_exit).
    const exitedEmpty = reducePlaybackState(
      { ...live.state, timeline: [] },
      { type: "exit_live_override", serverNowUtcMs: 110_000, nowMonoMs: 1_050 },
    );
    expect(exitedEmpty.commands).toEqual([
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "empty_timeline" },
    ]);

    // afk_pause and afk_resume (both unlocked and un-unlocked).
    const afk = reducePlaybackState(exitedActive.state, { type: "afk_pause", nowMonoMs: 2_000 });
    expect(afk.state.status).toBe("afk_paused");
    expect(afk.state.userWantsPlay).toBe(false);
    expect(
      reducePlaybackState(afk.state, {
        type: "deck_error",
        deckId: "A",
        itemId: "i1",
        code: "x",
        nowMonoMs: 2_100,
        randomUnit: 0.5,
      }).commands,
    ).toEqual([]);
    const resumed = reducePlaybackState(afk.state, { type: "afk_resume", nowMonoMs: 3_000 });
    expect(resumed.state.status).toBe("buffering");
    expect(resumed.state.userWantsPlay).toBe(true);

    const lockedAfk = reducePlaybackState(createInitialPlaybackState({ channelId: "ch-1" }), {
      type: "afk_pause",
      nowMonoMs: 100,
    }).state;
    const lockedResumed = reducePlaybackState(lockedAfk, { type: "afk_resume", nowMonoMs: 200 });
    expect(lockedResumed.state.status).toBe("unlocking");
    expect(lockedResumed.commands).toEqual([{ type: "unlock_audio" }]);

    // gesture_unlock from afk_paused when !audioUnlocked sets status to unlocking; from buffering preserves buffering.
    const gestureFromAfk = reducePlaybackState(lockedAfk, { type: "gesture_unlock", nowMonoMs: 250 });
    expect(gestureFromAfk.state.status).toBe("unlocking");
    const gestureFromBuf = reducePlaybackState(
      { ...lockedAfk, status: "buffering" },
      { type: "gesture_unlock", nowMonoMs: 260 },
    );
    expect(gestureFromBuf.state.status).toBe("buffering");
  });
});
