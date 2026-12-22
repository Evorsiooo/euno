/**
 * Event handlers. Each one records what the event says (intent or observation)
 * and does nothing else; what to do about it is decided in `settle`.
 */
import { emit, isActive, patch, stopAll, type Run } from "./run";
import { isCurrentGeneration, withDeck } from "./decks";
import { outgoingDeckFailed, recover } from "./recovery";
import { handleStandbyFailure } from "./transitions";
import { requestRefresh } from "./housekeeping";
import { type MonoMs } from "../clock/time";
import { type DeckId, type PlaybackEvent } from "./types";

type Of<T extends PlaybackEvent["type"]> = Extract<PlaybackEvent, { readonly type: T }>;

function activeDeckOf(run: Run): DeckId | null {
  const transport = run.state.transport;
  return transport.kind === "loading" || transport.kind === "playing" ? transport.deck : null;
}

/** The listener asked for sound. Audio may still need a user gesture to start. */
export function onUserPlay(run: Run): void {
  patch(run, { intent: { wantsPlay: true, afkPaused: false }, retryStreak: 0 });
  if (run.state.transport.kind === "failed") {
    patch(run, { transport: { kind: "idle" } });
  }
  // Ask again even while a request is pending: a browser may never answer one, and only a new press can unstick it.
  if (run.state.audio !== "ready") {
    patch(run, { audio: "unlocking" });
    emit(run, { type: "unlock_audio" });
  }
}

/** The listener stopped playback. */
export function onUserPause(run: Run): void {
  patch(run, { intent: { ...run.state.intent, wantsPlay: false } });
  stopAll(run);
}

/** The browser allowed audio. */
export function onAudioUnlocked(run: Run): void {
  patch(run, { audio: "ready" });
}

/** The browser took audio away (call, another app). Nothing can play until a gesture resumes it. */
export function onAudioInterrupted(run: Run): void {
  patch(run, { audio: "interrupted" });
  stopAll(run);
}

/** A deck's media element stopped by itself. The listener sees "paused"; playing again resyncs to live. */
export function onDeckPaused(run: Run, event: Of<"deck_paused">): void {
  const state = run.state.decks[event.deck];
  if (!isCurrentGeneration(run.state, event.deck, event.generation) || !state.commandedPlaying) {
    return;
  }
  patch(run, { intent: { ...run.state.intent, wantsPlay: false } });
  stopAll(run);
}

/** The host says a deck has enough data to play. */
export function onDeckReady(run: Run, event: Of<"deck_ready">): void {
  if (isCurrentGeneration(run.state, event.deck, event.generation)) {
    run.state = withDeck(run.state, event.deck, { ready: true });
  }
}

/** One tick is not enough: a track that moves once and then stops must still use up its retries. */
function forgetRetries(run: Run, since: MonoMs | null, now: MonoMs): void {
  if (since !== null && now - since >= run.cfg.healthyRunMs && run.state.retryStreak > 0) {
    patch(run, { retryStreak: 0 });
  }
}

/** A position report. Any change counts as progress, so a seek landing slightly early is not a stall. */
export function onDeckProgress(run: Run, event: Of<"deck_progress">): void {
  if (!isCurrentGeneration(run.state, event.deck, event.generation)) {
    return;
  }
  const state = run.state.decks[event.deck];
  const moved = state.position === null || state.position.mediaMs !== event.mediaMs;
  // The first report only says where the track is; a run starts when the position has moved from there.
  const since = state.runningSinceMono ?? (moved && state.position !== null ? event.now : null);
  run.state = withDeck(run.state, event.deck, {
    runningSinceMono: since,
    position: { mediaMs: event.mediaMs, atMono: event.now },
    lastAdvanceAtMono: moved ? event.now : state.lastAdvanceAtMono,
  });
  if (moved && activeDeckOf(run) === event.deck && state.commandedPlaying) {
    forgetRetries(run, since, event.now);
  }
}

/** A deck failed. Stale reports are ignored; a failure on the standby deck never touches the audible one. */
export function onDeckError(run: Run, event: Of<"deck_error">): void {
  if (!isCurrentGeneration(run.state, event.deck, event.generation)) {
    return;
  }
  patch(run, { randomUnit: event.randomUnit });
  // The file may be gone (its track was deleted): the schedule is read again while the player recovers.
  requestRefresh(run, "deck_failed");
  const { transport } = run.state;
  if (transport.kind === "fading" && transport.to === event.deck) {
    emit(run, { type: "cancel_transition", toDeck: transport.to });
    handleStandbyFailure(run, event.deck);
    patch(run, { transport: { kind: "playing", deck: transport.from } });
  } else if (transport.kind === "fading") {
    outgoingDeckFailed(run, transport, event.code);
  } else if (activeDeckOf(run) === event.deck) {
    recover(run, event.code);
  } else {
    handleStandbyFailure(run, event.deck);
  }
}

/** A new timeline arrived with a fresh server time reading. */
export function onTimelineLoaded(run: Run, event: Of<"timeline_loaded">): void {
  patch(run, {
    timeline: event.items,
    clock: { utc: event.serverNowUtcMs, atMono: event.now },
    lastRefreshMono: event.now,
    lastClockResyncMono: event.now,
  });
}

/** A fresh server time reading. */
export function onClockSynced(run: Run, event: Of<"clock_synced">): void {
  patch(run, { clock: { utc: event.serverNowUtcMs, atMono: event.now }, lastClockResyncMono: event.now });
}

/** Live broadcast took over: auto-DJ sound stops until it ends. */
export function onLiveStart(run: Run): void {
  patch(run, { source: "live" });
  stopAll(run);
}

/** Live broadcast ended: go back to the schedule at the current server time. */
export function onLiveEnd(run: Run, event: Of<"live_end">): void {
  patch(run, {
    source: "auto-dj",
    clock: { utc: event.serverNowUtcMs, atMono: event.now },
    lastRefreshMono: null,
    refreshDueMono: event.now,
  });
}

/** The idle guard paused playback. */
export function onAfkPause(run: Run): void {
  patch(run, { intent: { ...run.state.intent, afkPaused: true } });
  stopAll(run);
}

/** The listener confirmed they are still there. */
export function onAfkResume(run: Run): void {
  patch(run, { intent: { ...run.state.intent, afkPaused: false } });
}

/** The tab became visible or the network came back: refresh clock and timeline, spread over time. */
export function onWoke(run: Run, event: Of<"woke">): void {
  if (!isActive(run.state)) {
    // Nobody is listening: nothing to resync until play is pressed.
    patch(run, { randomUnit: event.randomUnit });
    return;
  }
  patch(run, {
    randomUnit: event.randomUnit,
    refreshDueMono: run.state.refreshDueMono ?? ((event.now + Math.round(event.randomUnit * run.cfg.refreshJitterMaxMs)) as typeof event.now),
    lastClockResyncMono: event.now,
  });
  emit(run, { type: "resync_clock", reason: "wake" });
}
