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

describe("core/playback/dualDeckMachine — stalls, errors, reconnect, wake recovery", () => {
  it("detects playing and buffering stalls at exact threshold, reconnects on timer, and recovers", () => {
    const t1 = makeItem("i1", 100_000, 60_000);
    const unlocked = applyAll(createInitialPlaybackState({ channelId: "ch-1" }), [
      { type: "gesture_unlock", nowMonoMs: 0 },
      { type: "audio_unlocked", nowMonoMs: 10 },
      { type: "load_timeline", items: [t1], serverNowUtcMs: 101_000, nowMonoMs: 20 },
    ]);

    // Buffering stall: loadedAtMonoMs=20; at 8_019 not stalled, at 8_020 stalled.
    expect(
      reducePlaybackState(unlocked, { type: "tick", nowMonoMs: 8_019, serverNowUtcMs: 109_000, randomUnit: 0.5 }).state
        .status,
    ).toBe("buffering");
    const bufStalled = reducePlaybackState(unlocked, {
      type: "tick",
      nowMonoMs: 8_020,
      serverNowUtcMs: 109_020,
      randomUnit: 0.5,
    });
    expect(bufStalled.state.status).toBe("stalled");
    expect(bufStalled.commands).toEqual([]);

    // Non-advancing deck_progress does NOT recover from stalled or buffering; mismatched itemId is ignored.
    expect(
      reducePlaybackState(bufStalled.state, {
        type: "deck_progress",
        deckId: "A",
        itemId: "wrong",
        mediaPositionMs: 5_000,
        nowMonoMs: 8_100,
      }).commands,
    ).toEqual([]);
    const nonAdv = reducePlaybackState(bufStalled.state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 1_100,
      nowMonoMs: 8_100,
    });
    expect(nonAdv.state.status).toBe("stalled");
    expect(nonAdv.commands).toEqual([]);

    // Advancing deck_progress on standby deck does NOT recover active state.
    const standbyProg = reducePlaybackState(bufStalled.state, {
      type: "deck_progress",
      deckId: "B",
      itemId: "i1",
      mediaPositionMs: 5_000,
      nowMonoMs: 8_150,
    });
    expect(standbyProg.state.status).toBe("stalled");

    // Playing stall and reconnect schedule with stall_timeout errorCode.
    let playing = reducePlaybackState(unlocked, {
      type: "deck_ready",
      deckId: "A",
      itemId: "i1",
      durationMs: 60_000,
      nowMonoMs: 30,
    }).state;
    playing = reducePlaybackState(playing, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 1_500,
      nowMonoMs: 1_000,
    }).state;
    expect(
      reducePlaybackState(playing, { type: "tick", nowMonoMs: 8_999, serverNowUtcMs: 109_000, randomUnit: 0.5 }).state
        .status,
    ).toBe("playing");
    const stalled = reducePlaybackState(playing, {
      type: "tick",
      nowMonoMs: 9_000,
      serverNowUtcMs: 109_000,
      randomUnit: 0.5,
    });
    expect(stalled.state.status).toBe("stalled");

    const recon1 = reducePlaybackState(
      stalled.state,
      { type: "tick", nowMonoMs: 9_100, serverNowUtcMs: 109_100, randomUnit: 0.5 },
      { maxReconnectAttempts: 2, baseDelayMs: 1_000, jitterRatio: 0 },
    );
    expect(recon1.state.status).toBe("reconnecting");
    expect(recon1.state.errorCode).toBe("stall_timeout");
    expect(recon1.commands).toEqual([{ type: "schedule_reconnect", attempt: 1, delayMs: 1_000, runAtMonoMs: 10_100 }]);

    // Tick before nextReconnectMonoMs stays reconnecting; tick at 10_100 triggers startActiveTimelineSync.
    const waiting = reducePlaybackState(recon1.state, {
      type: "tick",
      nowMonoMs: 10_099,
      serverNowUtcMs: 110_099,
      randomUnit: 0.5,
    });
    expect(waiting.state.status).toBe("reconnecting");
    expect(waiting.commands).toEqual([]);

    const due = reducePlaybackState(waiting.state, {
      type: "tick",
      nowMonoMs: 10_100,
      serverNowUtcMs: 110_100,
      randomUnit: 0.5,
    });
    expect(due.state.status).toBe("buffering");
    expect(due.state.nextReconnectMonoMs).toBeNull();
    expect(due.commands[0]).toEqual({ type: "load_deck", deckId: "A", item: t1, startPositionMs: 10_200 });

    // deck_ready while nextReconnectMonoMs !== null emits cancel_reconnect too.
    const readyWithRecon = reducePlaybackState(
      { ...due.state, nextReconnectMonoMs: 15_000 },
      { type: "deck_ready", deckId: "A", itemId: "i1", durationMs: 60_000, nowMonoMs: 10_200 },
    );
    expect(readyWithRecon.commands).toEqual([
      { type: "play_deck", deckId: "A", itemId: "i1", startPositionMs: 10_200 },
      { type: "cancel_reconnect" },
    ]);

    // Advancing progress while buffering (without nextReconnectMonoMs) recovers to playing with no commands.
    const bufRec = reducePlaybackState(due.state, {
      type: "deck_progress",
      deckId: "A",
      itemId: "i1",
      mediaPositionMs: 10_500,
      nowMonoMs: 10_300,
    });
    expect(bufRec.state.status).toBe("playing");
    expect(bufRec.commands).toEqual([]);

    // Standby deck error during playing clears preloadedItemId; standby error during buffering schedules reconnect.
    const standbyPlayErr = reducePlaybackState(
      { ...bufRec.state, preloadedItemId: "i2" },
      { type: "deck_error", deckId: "B", itemId: "i2", code: "net", nowMonoMs: 10_400, randomUnit: 0.5 },
    );
    expect(standbyPlayErr.state.preloadedItemId).toBeNull();
    expect(standbyPlayErr.commands).toEqual([]);

    const standbyBufErr = reducePlaybackState(
      { ...due.state, preloadedItemId: "i2" },
      { type: "deck_error", deckId: "B", itemId: "i2", code: "buf_net", nowMonoMs: 10_450, randomUnit: 0.5 },
    );
    expect(standbyBufErr.state.status).toBe("reconnecting");

    // Exhausting maxReconnectAttempts pauses both decks and enters error.
    const err1 = reducePlaybackState(
      standbyPlayErr.state,
      { type: "deck_error", deckId: "A", itemId: "i1", code: "decode", nowMonoMs: 10_500, randomUnit: 0.5 },
      { maxReconnectAttempts: 1 },
    );
    const errMax = reducePlaybackState(
      err1.state,
      { type: "deck_error", deckId: "A", itemId: "i1", code: "fatal", nowMonoMs: 11_000, randomUnit: 0.5 },
      { maxReconnectAttempts: 1 },
    );
    expect(errMax.state.status).toBe("error");
    expect(errMax.state.errorCode).toBe("fatal");
    expect(errMax.state.decks.A.playing).toBe(false);
    expect(errMax.state.decks.B.playing).toBe(false);
    expect(errMax.commands).toEqual([
      { type: "pause_deck", deckId: "A" },
      { type: "pause_deck", deckId: "B" },
      { type: "cancel_reconnect" },
    ]);
  });

  it("handles visibility_visible, network_online, inactive ticks, and ignored errors cleanly", () => {
    const t1 = makeItem("i1", 100_000, 60_000);
    const idle = createInitialPlaybackState({ channelId: "ch-1" });
    expect(reducePlaybackState(idle, { type: "tick", nowMonoMs: 10, serverNowUtcMs: 100, randomUnit: 0.5 }).commands).toEqual([]);
    expect(
      reducePlaybackState(idle, { type: "deck_error", deckId: "A", itemId: null, code: "x", nowMonoMs: 10, randomUnit: 0.5 })
        .commands,
    ).toEqual([]);

    // audio_unlocked when userWantsPlay === false transitions to idle.
    const unlockedNoPlay = reducePlaybackState(idle, { type: "audio_unlocked", nowMonoMs: 15 });
    expect(unlockedNoPlay.state.status).toBe("idle");
    expect(unlockedNoPlay.commands).toEqual([]);

    // user_play when already unlocked without lastServerNowUtcMs requests empty_timeline.
    const playNoTime = reducePlaybackState(unlockedNoPlay.state, { type: "user_play", nowMonoMs: 20 });
    expect(playNoTime.state.status).toBe("buffering");
    expect(playNoTime.commands).toEqual([
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "empty_timeline" },
    ]);

    // Wake while playing only emits resync_clock + wake_resync refresh without resetting buffering.
    const playing = applyAll(playNoTime.state, [
      { type: "load_timeline", items: [t1], serverNowUtcMs: 105_000, nowMonoMs: 30 },
      { type: "deck_ready", deckId: "A", itemId: "i1", durationMs: 60_000, nowMonoMs: 40 },
    ]);
    const wakeHealthy = reducePlaybackState(playing, { type: "visibility_visible", nowMonoMs: 500 });
    expect(wakeHealthy.state.status).toBe("playing");
    expect(wakeHealthy.commands).toEqual([
      { type: "resync_clock", reason: "visibility_visible" },
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "wake_resync" },
    ]);

    // Wake while reconnecting (nextReconnectMonoMs !== null) emits cancel_reconnect + load_deck.
    const recon = reducePlaybackState(playing, {
      type: "deck_error",
      deckId: "A",
      itemId: "i1",
      code: "net",
      nowMonoMs: 600,
      randomUnit: 0.5,
    }).state;
    const wakeRecon = reducePlaybackState(recon, { type: "visibility_visible", nowMonoMs: 700 });
    expect(wakeRecon.state.status).toBe("buffering");
    expect(wakeRecon.commands.map((c) => c.type)).toEqual([
      "resync_clock",
      "request_timeline_refresh",
      "cancel_reconnect",
      "load_deck",
      "set_deck_gain",
    ]);

    // Wake while stalled and lastServerNowUtcMs === null resets to buffering without load_deck or cancel_reconnect.
    const stalledNoUtc = { ...playing, status: "stalled" as const, lastServerNowUtcMs: null, nextReconnectMonoMs: null };
    const wakeNoUtc = reducePlaybackState(stalledNoUtc, { type: "network_online", nowMonoMs: 800 });
    expect(wakeNoUtc.state.status).toBe("buffering");
    expect(wakeNoUtc.commands).toEqual([
      { type: "resync_clock", reason: "network_online" },
      { type: "request_timeline_refresh", channelId: "ch-1", reason: "wake_resync" },
    ]);

    // Inactive ticks in unlocking, afk_paused, and error states return no commands.
    for (const st of ["unlocking", "afk_paused", "error"] as const) {
      const inactiveState = { ...playing, status: st };
      expect(
        reducePlaybackState(inactiveState, { type: "tick", nowMonoMs: 900, serverNowUtcMs: 106_000, randomUnit: 0.5 })
          .commands,
      ).toEqual([]);
    }
  });
});
