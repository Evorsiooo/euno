/**
 * Looking ahead: preloading the next item onto the standby deck and scheduling
 * the crossfade into it. Decisions here depend only on state and the current
 * time, never on how often the machine runs.
 */
import { resolveTransitionExecution } from "../automix/transitionPlanner";
import { utcPlus, type UtcMs } from "../clock/time";
import { itemAfter, itemById, expectedPosition, overlapBetween } from "./timeline";
import { itemGain, loadDeck, otherDeck, withDeck, withTempoPolicy } from "./decks";
import { emitTempoPlan } from "./tempoCommands";
import { emit, patch, releaseDeck, type Run } from "./run";
import { type DeckId, type TimelineItem } from "./types";

function failuresFor(run: Run, item: TimelineItem): number {
  const failure = run.state.preloadFailure;
  return failure !== null && failure.itemId === item.itemId ? failure.count : 0;
}

/** Loads `next` onto `standby`, or gives up on it after too many failures. */
function preload(run: Run, standby: DeckId, next: TimelineItem): void {
  if (failuresFor(run, next) >= run.cfg.maxLoadAttempts) {
    return;
  }
  // Whether this device tempo matches is decided here, once, so a tier change mid-ramp only affects the next transition.
  const item = withTempoPolicy(next, run.state.tier.allowTempoMatch);
  const loaded = loadDeck(run.state, standby, item, item.cueInMs, run.now, run.cfg);
  run.state = loaded.state;
  emit(run, loaded.command);
  emitTempoPlan(run, standby, loaded.state.decks[standby].slot?.generation ?? 0, item, item.startUtcMs);
}

function notePreloadFailure(run: Run, next: TimelineItem): void {
  patch(run, { preloadFailure: { itemId: next.itemId, count: failuresFor(run, next) + 1 } });
}

/**
 * Starts `to` at the item boundary and fades into it. If the deck was not
 * ready until after the boundary, the fade is skipped and the switch is a clean
 * cut at the current position instead of a fade into nothing.
 */
function scheduleFade(run: Run, from: DeckId, to: DeckId, current: TimelineItem, next: TimelineItem, serverNow: UtcMs): void {
  const toSlot = run.state.decks[to].slot;
  const fromSlot = run.state.decks[from].slot;
  if (toSlot === null || fromSlot === null) {
    return;
  }
  const execution = resolveTransitionExecution({
    overlapMs: overlapBetween(current, next),
    outgoingIsJingle: current.isJingle,
    incomingIsJingle: next.isJingle,
    tierCapabilities: run.state.tier,
    minimalMaxCrossfadeMs: run.cfg.minimalMaxCrossfadeMs,
  });
  const late = serverNow - next.startUtcMs > run.cfg.lateFadeToleranceMs;
  const startsAt = late ? serverNow : next.startUtcMs;
  const fadeMs = late ? 0 : execution.fadeMs;
  emit(run, {
    type: "schedule_transition",
    fromDeck: from,
    toDeck: to,
    toGeneration: toSlot.generation,
    startsAtUtcMs: startsAt,
    fadeMs,
    curve: late ? "hard_cut" : execution.curve,
    fromGain: itemGain(current, run.cfg),
    toGain: itemGain(next, run.cfg),
    toStartPositionMs: expectedPosition(toSlot.item, startsAt),
  });
  run.state = withDeck(run.state, to, { commandedPlaying: true });
  patch(run, { transport: { kind: "fading", from, to, startsAtUtcMs: startsAt, endsAtUtcMs: utcPlus(startsAt, fadeMs) } });
}

/** Preloads the next item when its window opens, and schedules the fade once the deck is ready. */
export function prepareNext(run: Run, deck: DeckId, loaded: TimelineItem, serverNow: UtcMs): void {
  // The newest copy: a DJ's skip shortens the item on air, and the fade must use its new end.
  const current = itemById(run.state.timeline, loaded.itemId) ?? loaded;
  const next = itemAfter(run.state.timeline, current);
  const standby = otherDeck(deck);
  const standbySlot = run.state.decks[standby].slot;
  if (next === null) {
    if (standbySlot !== null) {
      releaseDeck(run, standby);
    }
    return;
  }
  if (standbySlot === null || standbySlot.item.itemId !== next.itemId) {
    if (serverNow < next.startUtcMs - run.cfg.preloadLeadMs) {
      if (standbySlot !== null) {
        releaseDeck(run, standby);
      }
      return;
    }
    preload(run, standby, next);
    return;
  }
  if (run.state.decks[standby].ready) {
    scheduleFade(run, deck, standby, current, next, serverNow);
    return;
  }
  if (run.now - standbySlot.loadedAtMono >= run.cfg.loadTimeoutMs) {
    notePreloadFailure(run, next);
    releaseDeck(run, standby);
    preload(run, standby, next);
  }
}

/** Handles a failed standby deck: count it, and retry within the limit. */
export function handleStandbyFailure(run: Run, standby: DeckId): void {
  const item = run.state.decks[standby].slot?.item;
  if (item !== undefined) {
    notePreloadFailure(run, item);
  }
  releaseDeck(run, standby);
}
