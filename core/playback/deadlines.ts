/**
 * Computes the next time the machine needs to run.
 *
 * Every deadline here mirrors a condition that `settle` acts on, so after a run
 * none of them is already due. The host may wake the machine later than asked;
 * nothing depends on being woken on time. Deadlines that must be exact (a fade
 * start) are in commands, for the host to run on the audio clock.
 */
import { earliestMono, laterMono, monoAtUtc, monoPlus, utcAt, type ClockAnchor, type MonoMs, type UtcMs } from "../clock/time";
import { type ResolvedPlaybackConfig } from "./config";
import { isActive } from "./run";
import { itemAfter, itemAt } from "./timeline";
import { type DeckId, type PlaybackState, type TimelineItem } from "./types";

type Deadlines = readonly (MonoMs | null)[];

function otherOf(deck: DeckId): DeckId {
  return deck === "A" ? "B" : "A";
}

function preloadDeadline(state: PlaybackState, anchor: ClockAnchor, deck: DeckId, next: TimelineItem, cfg: ResolvedPlaybackConfig): MonoMs | null {
  const standby = state.decks[otherOf(deck)];
  if (standby.slot?.item.itemId === next.itemId) {
    return standby.ready ? null : monoPlus(standby.slot.loadedAtMono, cfg.loadTimeoutMs);
  }
  const failure = state.preloadFailure;
  if (failure !== null && failure.itemId === next.itemId && failure.count >= cfg.maxLoadAttempts) {
    return null;
  }
  return monoAtUtc(anchor, (next.startUtcMs - cfg.preloadLeadMs) as UtcMs);
}

function lookaheadDeadline(state: PlaybackState, anchor: ClockAnchor, item: TimelineItem, cfg: ResolvedPlaybackConfig): MonoMs | null {
  if (itemAfter(state.timeline, item) !== null) {
    return null;
  }
  const due = monoAtUtc(anchor, (item.endUtcMs - cfg.timelineRefreshLeadMs) as UtcMs);
  return state.lastRefreshMono === null ? due : laterMono(due, monoPlus(state.lastRefreshMono, cfg.timelineRefreshCooldownMs));
}

function stallDeadline(lastAdvance: MonoMs | null, cfg: ResolvedPlaybackConfig): MonoMs | null {
  return lastAdvance === null ? null : monoPlus(lastAdvance, cfg.stallThresholdMs);
}

function playingDeadlines(state: PlaybackState, deck: DeckId, anchor: ClockAnchor | null, cfg: ResolvedPlaybackConfig): Deadlines {
  const deckState = state.decks[deck];
  const item = deckState.slot?.item;
  const stall = stallDeadline(deckState.lastAdvanceAtMono, cfg);
  if (item === undefined || anchor === null) {
    return [stall];
  }
  const next = itemAfter(state.timeline, item);
  return [
    stall,
    monoAtUtc(anchor, item.endUtcMs),
    next === null ? null : preloadDeadline(state, anchor, deck, next, cfg),
    lookaheadDeadline(state, anchor, item, cfg),
    state.lastDriftCheckMono === null ? null : monoPlus(state.lastDriftCheckMono, cfg.driftCheckIntervalMs),
  ];
}

function idleDeadlines(state: PlaybackState, anchor: ClockAnchor | null, now: MonoMs, cfg: ResolvedPlaybackConfig): Deadlines {
  if (anchor === null) {
    return [];
  }
  const serverNow = utcAt(anchor, now);
  if (itemAt(state.timeline, serverNow) !== null) {
    return [];
  }
  const future = state.timeline.find((item) => item.startUtcMs > serverNow);
  if (future !== undefined) {
    return [monoAtUtc(anchor, future.startUtcMs)];
  }
  return [state.lastRefreshMono === null ? null : monoPlus(state.lastRefreshMono, cfg.timelineRefreshCooldownMs)];
}

function transportDeadlines(state: PlaybackState, anchor: ClockAnchor | null, now: MonoMs, cfg: ResolvedPlaybackConfig): Deadlines {
  const { transport } = state;
  switch (transport.kind) {
    case "loading": {
      const slot = state.decks[transport.deck].slot;
      return [slot === null ? null : monoPlus(slot.loadedAtMono, cfg.loadTimeoutMs)];
    }
    case "playing":
      return playingDeadlines(state, transport.deck, anchor, cfg);
    case "fading":
      return [anchor === null ? null : monoAtUtc(anchor, transport.endsAtUtcMs), stallDeadline(state.decks[transport.from].lastAdvanceAtMono, cfg)];
    case "recovering":
      return [transport.retryAtMono];
    case "idle":
      return idleDeadlines(state, anchor, now, cfg);
    case "failed":
      return [];
  }
}

function clockDeadline(state: PlaybackState, cfg: ResolvedPlaybackConfig): MonoMs | null {
  const { clock, lastClockResyncMono } = state;
  if (clock === null) {
    return lastClockResyncMono === null ? null : monoPlus(lastClockResyncMono, cfg.timelineRefreshCooldownMs);
  }
  const base = lastClockResyncMono !== null && lastClockResyncMono > clock.atMono ? lastClockResyncMono : clock.atMono;
  return monoPlus(base, cfg.clockStaleAfterMs);
}

/**
 * The next time the machine needs to run, or `null` when it only needs events.
 * Never earlier than `now + 1`, so a host loop cannot spin.
 */
export function nextWake(state: PlaybackState, now: MonoMs, cfg: ResolvedPlaybackConfig): MonoMs | null {
  const refresh = state.refreshDueMono;
  const deadlines: Deadlines = isActive(state) && state.transport.kind !== "failed"
    ? [
        refresh,
        clockDeadline(state, cfg),
        // Keeps gaps between runs short enough that a long gap really means a suspended page.
        monoPlus(now, Math.floor(cfg.suspendGapMs / 2)),
        ...transportDeadlines(state, state.clock, now, cfg),
      ]
    : [refresh];
  const earliest = earliestMono(deadlines);
  return earliest === null ? null : laterMono(earliest, monoPlus(now, 1));
}
