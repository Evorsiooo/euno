/**
 * Internal state-transition helpers for the dual-deck playback state machine.
 */
import { computeRemainingMs } from "../clock/serverClock";
import { computeExpectedMediaPositionMs, evaluatePlaybackDrift, type DriftServoConfig } from "./driftServo";
import { type DeckId, type DeckSnapshot, type PlaybackCommand, type PlaybackState, type ScheduledTimelineItem } from "./types";

/** Resolved non-optional configuration values for {@link reducePlaybackState}. */
export interface ResolvedMachineConfig {
  readonly preloadLeadMs: number;
  readonly transitionDurationMs: number;
  readonly crossfadeStallGraceMs: number;
  readonly timelineRefreshLeadMs: number;
  readonly timelineRefreshCooldownMs: number;
  readonly stallThresholdMs: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterRatio: number;
  readonly maxReconnectAttempts: number;
  readonly driftServo: DriftServoConfig | undefined;
}

/** Deterministic transition output returned by playback state reducers. */
export interface PlaybackTransition {
  readonly state: PlaybackState;
  readonly commands: readonly PlaybackCommand[];
}

export function updateDeck(state: PlaybackState, deckId: DeckId, patch: Partial<DeckSnapshot>): PlaybackState {
  return { ...state, decks: { ...state.decks, [deckId]: { ...state.decks[deckId], ...patch } } };
}

export function findItemAtUtc(items: readonly ScheduledTimelineItem[], utcMs: number): ScheduledTimelineItem | null {
  return items.find((item) => utcMs >= item.startUtcMs && utcMs < item.startUtcMs + item.durationMs) ?? null;
}

function findNextItem(items: readonly ScheduledTimelineItem[], currentItemId: string): ScheduledTimelineItem | null {
  const idx = items.findIndex((entry) => entry.itemId === currentItemId);
  return idx >= 0 ? (items[idx + 1] ?? null) : null;
}

export function loadItemIntoDeck(
  state: PlaybackState,
  deckId: DeckId,
  item: ScheduledTimelineItem,
  startPosMs: number,
  nowMonoMs: number,
  gain: number,
): PlaybackTransition {
  const next = updateDeck(state, deckId, {
    itemId: item.itemId, trackId: item.trackId, mediaUrl: item.mediaUrl,
    loadedAtMonoMs: nowMonoMs, lastProgressAtMonoMs: nowMonoMs,
    mediaPositionMs: startPosMs, durationMs: item.durationMs,
    gain, playbackRate: 1, ready: false, playing: false,
  });
  return {
    state: next,
    commands: [{ type: "load_deck", deckId, item, startPositionMs: startPosMs }, { type: "set_deck_gain", deckId, gain }],
  };
}

export function startActiveTimelineSync(
  state: PlaybackState,
  serverUtcMs: number,
  nowMonoMs: number,
): PlaybackTransition {
  if (!state.audioUnlocked || !state.userWantsPlay || state.mode === "live" || state.status === "afk_paused") {
    return { state, commands: [] };
  }
  const activeItem = findItemAtUtc(state.timeline, serverUtcMs);
  if (activeItem === null) {
    return {
      state: { ...state, status: "buffering", lastRefreshRequestedMonoMs: nowMonoMs },
      commands: [{ type: "request_timeline_refresh", channelId: state.channelId, reason: "empty_timeline" }],
    };
  }
  const startPos = computeExpectedMediaPositionMs(activeItem, serverUtcMs);
  const loaded = loadItemIntoDeck(state, state.activeDeck, activeItem, startPos, nowMonoMs, 1);
  return {
    state: {
      ...loaded.state,
      status: "buffering",
      currentItemId: activeItem.itemId,
      preloadedItemId: null,
      transitionTargetItemId: null,
      transitionStartedAtMonoMs: null,
      errorCode: null,
    },
    commands: loaded.commands,
  };
}

export function pauseBothDecks(
  state: PlaybackState,
  targetStatus: PlaybackState["status"],
  userWantsPlay: boolean,
): PlaybackTransition {
  const commands: PlaybackCommand[] = [
    { type: "pause_deck", deckId: state.activeDeck },
    { type: "pause_deck", deckId: state.standbyDeck },
  ];
  if (state.nextReconnectMonoMs !== null || state.status === "reconnecting") {
    commands.push({ type: "cancel_reconnect" });
  }
  let next = updateDeck(state, "A", { playing: false });
  next = updateDeck(next, "B", { playing: false });
  return {
    state: {
      ...next,
      status: targetStatus,
      userWantsPlay,
      transitionTargetItemId: null,
      transitionStartedAtMonoMs: null,
      reconnectAttempt: 0,
      nextReconnectMonoMs: null,
      stallStartedMonoMs: null,
    },
    commands,
  };
}

function maybePreloadNext(
  state: PlaybackState,
  upcoming: ScheduledTimelineItem | null,
  remainingMs: number,
  nowMonoMs: number,
  cfg: ResolvedMachineConfig,
): PlaybackTransition {
  if (upcoming === null || remainingMs > cfg.preloadLeadMs || state.preloadedItemId === upcoming.itemId) {
    return { state, commands: [] };
  }
  const loaded = loadItemIntoDeck(state, state.standbyDeck, upcoming, upcoming.trimStartMs, nowMonoMs, 0);
  return { state: { ...loaded.state, preloadedItemId: upcoming.itemId }, commands: loaded.commands };
}

export function completeDeckTransition(
  state: PlaybackState,
  newActiveDeck: DeckId,
  itemId: string,
  nowMonoMs: number,
): PlaybackTransition {
  const oldDeck: DeckId = newActiveDeck === "A" ? "B" : "A";
  let next = updateDeck(state, newActiveDeck, { gain: 1, playing: true, lastProgressAtMonoMs: nowMonoMs });
  next = updateDeck(next, oldDeck, { gain: 0, playing: false });
  return {
    state: {
      ...next,
      activeDeck: newActiveDeck, standbyDeck: oldDeck, currentItemId: itemId,
      preloadedItemId: null, transitionTargetItemId: null, transitionStartedAtMonoMs: null,
      status: next.mode === "live" ? "live_override" : "playing",
    },
    commands: [
      { type: "set_deck_gain", deckId: newActiveDeck, gain: 1 },
      { type: "set_deck_gain", deckId: oldDeck, gain: 0 },
      { type: "pause_deck", deckId: oldDeck },
    ],
  };
}

function maybeStartTransition(
  state: PlaybackState,
  upcoming: ScheduledTimelineItem | null,
  remainingMs: number,
  nowMonoMs: number,
  cfg: ResolvedMachineConfig,
): PlaybackTransition {
  if (upcoming === null || remainingMs > cfg.transitionDurationMs || state.status !== "playing") {
    return { state, commands: [] };
  }
  if (state.preloadedItemId !== upcoming.itemId || state.transitionTargetItemId === upcoming.itemId) {
    return { state, commands: [] };
  }
  const fadeMs = Math.min(cfg.transitionDurationMs, upcoming.durationMs);
  return {
    state: { ...state, status: "crossfading", transitionTargetItemId: upcoming.itemId, transitionStartedAtMonoMs: nowMonoMs },
    commands: [
      {
        type: "schedule_transition", fromDeck: state.activeDeck, toDeck: state.standbyDeck,
        targetItemId: upcoming.itemId, startsAtUtcMs: upcoming.startUtcMs, durationMs: fadeMs,
      },
      { type: "play_deck", deckId: state.standbyDeck, itemId: upcoming.itemId, startPositionMs: upcoming.trimStartMs },
    ],
  };
}

function maybeApplyDrift(
  state: PlaybackState,
  currentItem: ScheduledTimelineItem,
  serverUtcMs: number,
  nowMonoMs: number,
  cfg: ResolvedMachineConfig,
): PlaybackTransition {
  if (state.status !== "playing") {
    return { state, commands: [] };
  }
  const deck = state.decks[state.activeDeck];
  const drift = evaluatePlaybackDrift(
    { engineProfile: state.engineProfile, item: currentItem, deck, serverNowUtcMs: serverUtcMs, nowMonoMs },
    cfg.driftServo,
  );
  if (drift.kind === "rate_nudge") {
    if (Math.abs(drift.playbackRate - deck.playbackRate) <= 1e-6) {
      return { state, commands: [] };
    }
    return {
      state: updateDeck(state, state.activeDeck, { playbackRate: drift.playbackRate }),
      commands: [{ type: "set_deck_rate", deckId: state.activeDeck, rate: drift.playbackRate }],
    };
  }
  if (drift.kind === "seek") {
    return {
      state: updateDeck(state, state.activeDeck, { lastSeekAtMonoMs: nowMonoMs, mediaPositionMs: drift.positionMs }),
      commands: [{ type: "seek_deck", deckId: state.activeDeck, positionMs: drift.positionMs }],
    };
  }
  return { state, commands: [] };
}

function isMonoTimedOut(startMonoMs: number | null, nowMonoMs: number, thresholdMs: number): boolean {
  return startMonoMs !== null && nowMonoMs - startMonoMs >= thresholdMs;
}

function isActiveDeckStalled(state: PlaybackState, nowMonoMs: number, stallThresholdMs: number): boolean {
  const deck = state.decks[state.activeDeck];
  return deck.playing && isMonoTimedOut(deck.lastProgressAtMonoMs ?? deck.loadedAtMonoMs, nowMonoMs, stallThresholdMs);
}

function isIncomingCrossfadeStalled(
  state: PlaybackState,
  incoming: DeckSnapshot,
  nowMonoMs: number,
  stallThresholdMs: number,
): boolean {
  const fallbackMono = incoming.lastProgressAtMonoMs ?? incoming.loadedAtMonoMs;
  const baseline =
    state.transitionStartedAtMonoMs !== null
      ? incoming.lastProgressAtMonoMs !== null
        ? Math.max(incoming.lastProgressAtMonoMs, state.transitionStartedAtMonoMs)
        : state.transitionStartedAtMonoMs
      : fallbackMono;
  return isMonoTimedOut(baseline, nowMonoMs, stallThresholdMs);
}

function evaluateCrossfadingRecovery(
  state: PlaybackState,
  nowMonoMs: number,
  cfg: ResolvedMachineConfig,
): PlaybackTransition | null {
  if (state.status !== "crossfading") {
    return null;
  }
  const incoming = state.decks[state.standbyDeck];
  const incomingStalled = isIncomingCrossfadeStalled(state, incoming, nowMonoMs, cfg.stallThresholdMs);
  const outgoingStalled = isActiveDeckStalled(state, nowMonoMs, cfg.stallThresholdMs);
  const timedOut = isMonoTimedOut(
    state.transitionStartedAtMonoMs,
    nowMonoMs,
    cfg.transitionDurationMs + cfg.crossfadeStallGraceMs,
  );
  if (!timedOut && !incomingStalled && !outgoingStalled) {
    return null;
  }
  const targetId = state.transitionTargetItemId ?? incoming.itemId;
  const canComplete = !incomingStalled && targetId !== null && incoming.itemId === targetId && (incoming.ready || incoming.playing);
  if (canComplete) {
    return completeDeckTransition(state, state.standbyDeck, targetId, nowMonoMs);
  }
  return {
    state: { ...state, status: "stalled", stallStartedMonoMs: nowMonoMs, transitionTargetItemId: null, transitionStartedAtMonoMs: null },
    commands: [],
  };
}

function isDeckStalled(state: PlaybackState, nowMonoMs: number, stallThresholdMs: number): boolean {
  if (state.status === "playing") {
    return isActiveDeckStalled(state, nowMonoMs, stallThresholdMs);
  }
  if (state.status === "buffering" && state.currentItemId !== null) {
    const deck = state.decks[state.activeDeck];
    return isMonoTimedOut(deck.lastProgressAtMonoMs ?? deck.loadedAtMonoMs, nowMonoMs, stallThresholdMs);
  }
  return false;
}

export function evaluatePlayingTick(
  state: PlaybackState,
  nowMonoMs: number,
  serverUtcMs: number,
  cfg: ResolvedMachineConfig,
): PlaybackTransition {
  const crossfadeRecovery = evaluateCrossfadingRecovery(state, nowMonoMs, cfg);
  if (crossfadeRecovery !== null) {
    return crossfadeRecovery;
  }
  if (isDeckStalled(state, nowMonoMs, cfg.stallThresholdMs)) {
    return { state: { ...state, status: "stalled", stallStartedMonoMs: nowMonoMs }, commands: [] };
  }
  const currentItem =
    state.currentItemId !== null ? (state.timeline.find((t) => t.itemId === state.currentItemId) ?? null) : null;
  if (currentItem === null) {
    return startActiveTimelineSync(state, serverUtcMs, nowMonoMs);
  }
  const remainingMs = computeRemainingMs(currentItem.startUtcMs, currentItem.durationMs, serverUtcMs);
  if (remainingMs === 0 && state.status !== "crossfading") {
    return startActiveTimelineSync(state, serverUtcMs, nowMonoMs);
  }
  const upcoming = findNextItem(state.timeline, currentItem.itemId);
  const s1 = maybePreloadNext(state, upcoming, remainingMs, nowMonoMs, cfg);
  const s2 = maybeStartTransition(s1.state, upcoming, remainingMs, nowMonoMs, cfg);
  const s3 = maybeApplyDrift(s2.state, currentItem, serverUtcMs, nowMonoMs, cfg);
  const commands: PlaybackCommand[] = [...s1.commands, ...s2.commands, ...s3.commands];
  let next = s3.state;
  const refreshDue =
    next.lastRefreshRequestedMonoMs === null ||
    nowMonoMs - next.lastRefreshRequestedMonoMs >= cfg.timelineRefreshCooldownMs;
  if (upcoming === null && remainingMs <= cfg.timelineRefreshLeadMs && refreshDue) {
    next = { ...next, lastRefreshRequestedMonoMs: nowMonoMs };
    commands.push({ type: "request_timeline_refresh", channelId: next.channelId, reason: "lookahead_low" });
  }
  return { state: next, commands };
}
