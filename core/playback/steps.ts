/**
 * One step per transport kind. Each step looks at the state and the current
 * time and does whatever is due; none of them depends on being called often.
 */
import { evaluatePlaybackDrift } from "./driftServo";
import { type UtcMs } from "../clock/time";
import { loadDeck, observedPositionNow, withDeck, withTempoPolicy } from "./decks";
import { requestRefresh } from "./housekeeping";
import { outgoingDeckFailed, recover } from "./recovery";
import { emit, patch, releaseDeck, stopAll, type Run } from "./run";
import { emitTempoPlan } from "./tempoCommands";
import { expectedPosition, itemAfter, itemAt, plannedRate, tempoEndUtcMs } from "./timeline";
import { prepareNext } from "./transitions";
import { type DeckId, type TimelineItem } from "./types";

/** Begins playing whatever the schedule says is on air now. */
export function startCurrent(run: Run, serverNow: UtcMs): void {
  const scheduled = itemAt(run.state.timeline, serverNow);
  stopAll(run);
  if (scheduled === null) {
    requestRefresh(run, "empty_timeline");
    return;
  }
  const item = withTempoPolicy(scheduled, run.state.tier.allowTempoMatch);
  const loaded = loadDeck(run.state, "A", item, expectedPosition(item, serverNow), run.now, run.cfg);
  run.state = loaded.state;
  emit(run, loaded.command);
  patch(run, { transport: { kind: "loading", deck: "A" } });
}

function startPlaying(run: Run, deck: DeckId, item: TimelineItem, generation: number, serverNow: UtcMs): void {
  emitTempoPlan(run, deck, generation, item, serverNow);
  emit(run, { type: "play_deck", deck, generation, positionMs: expectedPosition(item, serverNow) });
  run.state = withDeck(run.state, deck, { commandedPlaying: true, lastAdvanceAtMono: run.now, runningSinceMono: null, position: null });
  patch(run, { transport: { kind: "playing", deck } });
}

/** The active deck is loading: play when ready, restart if the schedule moved on, fail on timeout. */
export function loadingStep(run: Run, deck: DeckId, serverNow: UtcMs | null): void {
  const slot = run.state.decks[deck].slot;
  if (slot === null) {
    patch(run, { transport: { kind: "idle" } });
    return;
  }
  if (serverNow !== null && itemAt(run.state.timeline, serverNow)?.itemId !== slot.item.itemId) {
    startCurrent(run, serverNow);
    return;
  }
  if (serverNow !== null && run.state.decks[deck].ready) {
    startPlaying(run, deck, slot.item, slot.generation, serverNow);
    return;
  }
  if (run.now - slot.loadedAtMono >= run.cfg.loadTimeoutMs) {
    recover(run, "timeout");
  }
}

function needsResync(run: Run, item: TimelineItem, serverNow: UtcMs): boolean {
  if (serverNow >= item.endUtcMs) {
    return true;
  }
  const current = itemAt(run.state.timeline, serverNow);
  if (current === null || current.itemId === item.itemId) {
    return !run.state.timeline.some((entry) => entry.itemId === item.itemId);
  }
  // The next item may already be due while its deck is still loading: keep the
  // current one playing. Anything else means the schedule changed under us.
  return itemAfter(run.state.timeline, item)?.itemId !== current.itemId;
}

function checkDrift(run: Run, deck: DeckId, item: TimelineItem, serverNow: UtcMs): void {
  // The host owns the speed while the tempo plan runs, and a seek during a fade is audible: no correction until it ends.
  if (serverNow < tempoEndUtcMs(item)) {
    return;
  }
  const last = run.state.lastDriftCheckMono;
  if (last !== null && run.now - last < run.cfg.driftCheckIntervalMs) {
    return;
  }
  patch(run, { lastDriftCheckMono: run.now });
  const state = run.state.decks[deck];
  const slot = state.slot;
  const actual = observedPositionNow(state, run.now, run.cfg.driftMaxSampleAgeMs, serverNow);
  if (slot === null || actual === null || !state.commandedPlaying) {
    return;
  }
  const correction = evaluatePlaybackDrift(
    {
      engineProfile: run.state.engineProfile,
      expectedPositionMs: expectedPosition(item, serverNow),
      actualPositionMs: actual,
      playbackRate: state.rate,
      plannedRate: plannedRate(item, serverNow),
      sinceLoadMs: run.now - slot.loadedAtMono,
      sinceSeekMs: state.lastSeekAtMono === null ? null : run.now - state.lastSeekAtMono,
    },
    run.cfg.driftServo,
  );
  if (correction.kind === "rate_nudge" && Math.abs(correction.playbackRate - state.rate) > 1e-6) {
    emit(run, { type: "set_deck_rate", deck, rate: correction.playbackRate });
    run.state = withDeck(run.state, deck, { rate: correction.playbackRate });
  } else if (correction.kind === "seek") {
    emit(run, { type: "seek_deck", deck, generation: slot.generation, positionMs: expectedPosition(item, serverNow) });
    // After a seek the next report is a fresh baseline, not evidence of a stall.
    run.state = withDeck(run.state, deck, { lastSeekAtMono: run.now, position: null, lastAdvanceAtMono: run.now });
  }
}

/** The active deck is playing: watch for stalls, resync if the schedule moved, look ahead, correct drift. */
export function playingStep(run: Run, deck: DeckId, serverNow: UtcMs | null): void {
  const state = run.state.decks[deck];
  const slot = state.slot;
  if (slot === null) {
    patch(run, { transport: { kind: "idle" } });
    return;
  }
  if (state.lastAdvanceAtMono !== null && run.now - state.lastAdvanceAtMono >= run.cfg.stallThresholdMs) {
    recover(run, "stall");
    return;
  }
  if (serverNow === null) {
    return;
  }
  if (needsResync(run, slot.item, serverNow)) {
    startCurrent(run, serverNow);
    return;
  }
  prepareNext(run, deck, slot.item, serverNow);
  if (run.state.transport.kind !== "playing") {
    return;
  }
  checkDrift(run, deck, slot.item, serverNow);
  if (itemAfter(run.state.timeline, slot.item) === null && slot.item.endUtcMs - serverNow <= run.cfg.timelineRefreshLeadMs) {
    requestRefresh(run, "lookahead_low");
  }
}

/** A fade is scheduled or running: cancel it if the schedule changed, complete it when it ends. */
export function fadingStep(run: Run, serverNow: UtcMs | null): void {
  const transport = run.state.transport;
  if (transport.kind !== "fading") {
    return;
  }
  const from = run.state.decks[transport.from].slot;
  const to = run.state.decks[transport.to].slot;
  if (from === null || to === null) {
    patch(run, { transport: { kind: "idle" } });
    return;
  }
  if (itemAfter(run.state.timeline, from.item)?.itemId !== to.item.itemId) {
    emit(run, { type: "cancel_transition", toDeck: transport.to });
    releaseDeck(run, transport.to);
    patch(run, { transport: { kind: "playing", deck: transport.from } });
    return;
  }
  const fromState = run.state.decks[transport.from];
  if (fromState.lastAdvanceAtMono !== null && run.now - fromState.lastAdvanceAtMono >= run.cfg.stallThresholdMs) {
    outgoingDeckFailed(run, transport, "stall");
    return;
  }
  if (serverNow !== null && serverNow >= transport.endsAtUtcMs) {
    releaseDeck(run, transport.from);
    const toState = run.state.decks[transport.to];
    run.state = withDeck(run.state, transport.to, { lastAdvanceAtMono: toState.lastAdvanceAtMono ?? run.now });
    patch(run, { transport: { kind: "playing", deck: transport.to } });
  }
}

/** Waiting to retry after a failure: start again when the delay has passed. */
export function recoveringStep(run: Run, serverNow: UtcMs | null): void {
  const transport = run.state.transport;
  if (transport.kind === "recovering" && run.now >= transport.retryAtMono && serverNow !== null) {
    startCurrent(run, serverNow);
  }
}
