/**
 * Working context for one machine step: the state being built and the
 * commands collected so far. Internal to `core/playback/`.
 */
import { monoPlus, utcAt, type MonoMs, type UtcMs } from "../clock/time";
import { type ResolvedPlaybackConfig } from "./config";
import { emptyDeck } from "./decks";
import { type DeckId, type PlaybackCommand, type PlaybackState } from "./types";

/** State under construction plus the commands emitted so far. */
export interface Run {
  state: PlaybackState;
  readonly commands: PlaybackCommand[];
  readonly now: MonoMs;
  readonly cfg: ResolvedPlaybackConfig;
}

/** Starts a step from `state`. */
export function beginRun(state: PlaybackState, now: MonoMs, cfg: ResolvedPlaybackConfig): Run {
  return { state, commands: [], now, cfg };
}

/** Appends commands. */
export function emit(run: Run, ...commands: readonly PlaybackCommand[]): void {
  run.commands.push(...commands);
}

/** Replaces part of the state. */
export function patch(run: Run, changes: Partial<PlaybackState>): void {
  run.state = { ...run.state, ...changes };
}

/**
 * The single answer to "should sound be playing right now?". Every decision in
 * the machine asks this instead of repeating its own list of conditions.
 */
export function isActive(state: PlaybackState): boolean {
  return state.intent.wantsPlay && !state.intent.afkPaused && state.audio === "ready" && state.source === "auto-dj";
}

/** Estimated server time now, or `null` until the first clock reading. */
export function serverNowOf(state: PlaybackState, now: MonoMs): UtcMs | null {
  return state.clock === null ? null : utcAt(state.clock, now);
}

/** Stops and unloads both decks and returns the transport to idle. Used by every path that ends sound. */
export function stopAll(run: Run): void {
  const { transport } = run.state;
  if (transport.kind === "fading") {
    emit(run, { type: "cancel_transition", toDeck: transport.to });
  }
  for (const deck of ["A", "B"] as const) {
    const state = run.state.decks[deck];
    if (state.slot !== null || state.commandedPlaying) {
      emit(run, { type: "pause_deck", deck }, { type: "release_deck", deck });
    }
  }
  patch(run, { decks: { A: emptyDeck(), B: emptyDeck() }, transport: { kind: "idle" }, preloadFailure: null });
}

/** Stops and unloads one deck. */
export function releaseDeck(run: Run, deck: DeckId): void {
  emit(run, { type: "pause_deck", deck }, { type: "release_deck", deck });
  patch(run, { decks: { ...run.state.decks, [deck]: emptyDeck() } });
}

/** Time at which `delayMs` from now falls on the monotonic clock. */
export function inMs(run: Run, delayMs: number): MonoMs {
  return monoPlus(run.now, delayMs);
}
