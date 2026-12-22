/**
 * Deck helpers: loading, stopping and reading deck observations.
 */
import { computeLoudnessGainLinear } from "../automix/loudness";
import { mediaPlus, type MediaMs, type MonoMs, type UtcMs } from "../clock/time";
import { type ResolvedPlaybackConfig } from "./config";
import { mediaAdvanceMs } from "./tempo";
import { tempoEndUtcMs, tempoShapeOf } from "./timeline";
import { type DeckId, type DeckState, type PlaybackCommand, type PlaybackState, type TimelineItem } from "./types";

/** The other deck. */
export function otherDeck(deck: DeckId): DeckId {
  return deck === "A" ? "B" : "A";
}

/** A deck with nothing loaded. */
export function emptyDeck(): DeckState {
  return {
    slot: null,
    ready: false,
    position: null,
    lastAdvanceAtMono: null,
    runningSinceMono: null,
    lastSeekAtMono: null,
    commandedPlaying: false,
    rate: 1,
  };
}

/** Linear loudness-leveling gain for `item` at the station's target loudness. */
export function itemGain(item: TimelineItem, cfg: ResolvedPlaybackConfig): number {
  return computeLoudnessGainLinear({
    integratedLufs: item.integratedLufs,
    truePeakDb: item.truePeakDb,
    targetLufs: cfg.targetLufs,
  });
}

/** Replaces part of one deck. */
export function withDeck(state: PlaybackState, deck: DeckId, patch: Partial<DeckState>): PlaybackState {
  return { ...state, decks: { ...state.decks, [deck]: { ...state.decks[deck], ...patch } } };
}

/** True when an event for `deck` belongs to the load the machine currently expects there. */
export function isCurrentGeneration(state: PlaybackState, deck: DeckId, generation: number): boolean {
  return state.decks[deck].slot?.generation === generation;
}

/** Asks `deck` to load `item`. Returns the new state and the command. */
export function loadDeck(
  state: PlaybackState,
  deck: DeckId,
  item: TimelineItem,
  startPositionMs: MediaMs,
  now: MonoMs,
  cfg: ResolvedPlaybackConfig,
): { readonly state: PlaybackState; readonly command: PlaybackCommand } {
  const generation = state.nextGeneration;
  const next = withDeck({ ...state, nextGeneration: generation + 1 }, deck, {
    ...emptyDeck(),
    slot: { generation, item, loadedAtMono: now },
  });
  return {
    state: next,
    command: { type: "load_deck", deck, generation, item, startPositionMs, gain: itemGain(item, cfg) },
  };
}

/** The item as this device will play it: without its tempo plan when the device does not tempo match. Decided once, at load. */
export function withTempoPolicy(item: TimelineItem, tempoAllowed: boolean): TimelineItem {
  return tempoAllowed || item.tempoRatio === 1 ? item : { ...item, tempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 };
}

/**
 * Where the deck is now: its last report, moved forward by the time since. While
 * the item's tempo plan is running that is the planned speed; after it, the
 * deck's own rate. `null` if unknown or too old.
 */
export function observedPositionNow(deck: DeckState, now: MonoMs, maxAgeMs: number, serverNow: UtcMs): MediaMs | null {
  if (deck.position === null) {
    return null;
  }
  const age = now - deck.position.atMono;
  if (age > maxAgeMs) {
    return null;
  }
  const item = deck.slot?.item;
  if (item === undefined || item.tempoRatio === 1) {
    return mediaPlus(deck.position.mediaMs, Math.round(age * deck.rate));
  }
  const reportedAt = serverNow - age;
  const planEnd = tempoEndUtcMs(item);
  const shape = tempoShapeOf(item);
  const inPlan = Math.max(0, Math.min(serverNow, planEnd) - reportedAt);
  const afterPlan = age - inPlan;
  const planned = reportedAt < planEnd ? mediaAdvanceMs(shape, Math.min(serverNow, planEnd) - item.startUtcMs) - mediaAdvanceMs(shape, reportedAt - item.startUtcMs) : 0;
  return mediaPlus(deck.position.mediaMs, Math.round(planned + afterPlan * deck.rate));
}
