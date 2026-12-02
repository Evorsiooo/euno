/**
 * Internal event handlers for the dual-deck playback state machine.
 */
import { clampInteger, toSafeIntegerMs } from "../clock/serverClock";
import {
  completeDeckTransition,
  evaluatePlayingTick,
  findItemAtUtc,
  pauseBothDecks,
  startActiveTimelineSync,
  updateDeck,
  type PlaybackTransition,
  type ResolvedMachineConfig,
} from "./dualDeckHelpers";
import {
  type DeckId,
  type PlaybackCommand,
  type PlaybackState,
  type ScheduledTimelineItem,
} from "./types";

/**
 * Computes a jittered exponential-backoff delay in integer milliseconds.
 * `attempt` must be a non-negative integer; `randomUnit` must be finite in `[0, 1]`.
 */
export function computeReconnectDelayMs(
  attempt: number,
  randomUnit: number,
  config: {
    readonly baseDelayMs?: number;
    readonly maxDelayMs?: number;
    readonly jitterRatio?: number;
  } = {},
): number {
  const attemptInt = toSafeIntegerMs(attempt, "attempt");
  if (attemptInt < 0) {
    throw new RangeError("attempt must be non-negative");
  }
  if (!Number.isFinite(randomUnit) || randomUnit < 0 || randomUnit > 1) {
    throw new RangeError("randomUnit must be a finite number in [0, 1]");
  }
  const baseDelayMs = Math.max(1, toSafeIntegerMs(config.baseDelayMs ?? 1_000, "baseDelayMs"));
  const maxDelayMs = Math.max(baseDelayMs, toSafeIntegerMs(config.maxDelayMs ?? 30_000, "maxDelayMs"));
  const jitterRatio = config.jitterRatio ?? 0.25;
  if (!Number.isFinite(jitterRatio) || jitterRatio < 0 || jitterRatio > 0.5) {
    throw new RangeError("jitterRatio must be in [0, 0.5]");
  }
  const expBase = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, Math.min(attemptInt, 30)));
  const factor = 1 + jitterRatio * (randomUnit * 2 - 1);
  return clampInteger(Math.round(expBase * factor), baseDelayMs, maxDelayMs);
}

export function handleGestureOrPlay(
  state: PlaybackState,
  nowMonoMs: number,
  isUnlockEvent: boolean,
): PlaybackTransition {
  if (isUnlockEvent && state.audioUnlocked) {
    return { state, commands: [] };
  }
  if (!state.audioUnlocked) {
    const nextStatus = state.status === "idle" || state.status === "afk_paused" ? "unlocking" : state.status;
    return { state: { ...state, status: nextStatus, userWantsPlay: true }, commands: [{ type: "unlock_audio" }] };
  }
  const resumed: PlaybackState = { ...state, userWantsPlay: true, errorCode: null };
  if (resumed.mode === "live") {
    return { state: { ...resumed, status: "live_override" }, commands: [] };
  }
  if (resumed.lastServerNowUtcMs !== null) {
    return startActiveTimelineSync(resumed, resumed.lastServerNowUtcMs, nowMonoMs);
  }
  return {
    state: { ...resumed, status: "buffering", lastRefreshRequestedMonoMs: nowMonoMs },
    commands: [{ type: "request_timeline_refresh", channelId: resumed.channelId, reason: "empty_timeline" }],
  };
}

export function handleAudioUnlocked(state: PlaybackState, nowMonoMs: number): PlaybackTransition {
  const unlocked: PlaybackState = { ...state, audioUnlocked: true };
  if (unlocked.mode === "live") {
    return { state: { ...unlocked, status: "live_override" }, commands: [] };
  }
  if (!unlocked.userWantsPlay) {
    return { state: { ...unlocked, status: "idle" }, commands: [] };
  }
  if (unlocked.lastServerNowUtcMs !== null) {
    return startActiveTimelineSync(unlocked, unlocked.lastServerNowUtcMs, nowMonoMs);
  }
  return {
    state: { ...unlocked, status: "buffering", lastRefreshRequestedMonoMs: nowMonoMs },
    commands: [{ type: "request_timeline_refresh", channelId: unlocked.channelId, reason: "empty_timeline" }],
  };
}

export function handleLoadTimeline(
  state: PlaybackState,
  items: readonly ScheduledTimelineItem[],
  serverUtcMs: number,
  nowMonoMs: number,
): PlaybackTransition {
  const sorted = [...items].sort((a, b) => a.startUtcMs - b.startUtcMs);
  const next: PlaybackState = { ...state, timeline: sorted, lastServerNowUtcMs: serverUtcMs };
  if (!next.audioUnlocked || !next.userWantsPlay || next.mode === "live" || next.status === "afk_paused") {
    return { state: next, commands: [] };
  }
  const activeItem = findItemAtUtc(sorted, serverUtcMs);
  if (activeItem !== null && activeItem.itemId === next.currentItemId) {
    return { state: next, commands: [] };
  }
  return startActiveTimelineSync(next, serverUtcMs, nowMonoMs);
}

export function handleDeckReady(
  state: PlaybackState,
  deckId: DeckId,
  itemId: string,
  durationMs: number,
  nowMonoMs: number,
): PlaybackTransition {
  const deck = state.decks[deckId];
  if (deck.itemId !== itemId) {
    return { state, commands: [] };
  }
  let next = updateDeck(state, deckId, { ready: true, durationMs });
  const canStart =
    deckId === next.activeDeck &&
    next.currentItemId === itemId &&
    next.userWantsPlay &&
    next.audioUnlocked &&
    next.mode === "auto-dj";
  if (!canStart) {
    return { state: next, commands: [] };
  }
  next = updateDeck(next, deckId, { playing: true, lastProgressAtMonoMs: nowMonoMs });
  const commands: PlaybackCommand[] = [{ type: "play_deck", deckId, itemId, startPositionMs: deck.mediaPositionMs }];
  if (next.nextReconnectMonoMs !== null) {
    commands.push({ type: "cancel_reconnect" });
  }
  return {
    state: { ...next, status: "playing", reconnectAttempt: 0, nextReconnectMonoMs: null, stallStartedMonoMs: null, errorCode: null },
    commands,
  };
}

export function handleDeckProgress(
  state: PlaybackState,
  deckId: DeckId,
  itemId: string,
  mediaPositionMs: number,
  nowMonoMs: number,
): PlaybackTransition {
  const prev = state.decks[deckId];
  if (prev.itemId !== itemId) {
    return { state, commands: [] };
  }
  const advanced = prev.lastProgressAtMonoMs === null || mediaPositionMs > prev.mediaPositionMs;
  const next = updateDeck(state, deckId, {
    mediaPositionMs,
    playing: true,
    lastProgressAtMonoMs: advanced ? nowMonoMs : prev.lastProgressAtMonoMs,
  });
  const recovering = next.status === "stalled" || next.status === "reconnecting" || next.status === "buffering";
  if (deckId !== next.activeDeck || !advanced || !recovering) {
    return { state: next, commands: [] };
  }
  const commands: PlaybackCommand[] = next.nextReconnectMonoMs !== null ? [{ type: "cancel_reconnect" }] : [];
  return {
    state: { ...next, status: "playing", stallStartedMonoMs: null, reconnectAttempt: 0, nextReconnectMonoMs: null, errorCode: null },
    commands,
  };
}

function scheduleReconnect(
  state: PlaybackState,
  nowMonoMs: number,
  randomUnit: number,
  code: string,
  cfg: ResolvedMachineConfig,
): PlaybackTransition {
  if (state.reconnectAttempt >= cfg.maxReconnectAttempts) {
    const paused = pauseBothDecks(state, "error", state.userWantsPlay);
    return { state: { ...paused.state, errorCode: code }, commands: paused.commands };
  }
  const delayMs = computeReconnectDelayMs(state.reconnectAttempt, randomUnit, cfg);
  const nextAttempt = state.reconnectAttempt + 1;
  const runAtMonoMs = nowMonoMs + delayMs;
  return {
    state: {
      ...state,
      status: "reconnecting",
      reconnectAttempt: nextAttempt,
      nextReconnectMonoMs: runAtMonoMs,
      transitionTargetItemId: null,
      transitionStartedAtMonoMs: null,
      errorCode: code,
    },
    commands: [{ type: "schedule_reconnect", attempt: nextAttempt, delayMs, runAtMonoMs }],
  };
}

export function handleDeckError(
  state: PlaybackState,
  deckId: DeckId,
  nowMonoMs: number,
  randomUnit: number,
  code: string,
  cfg: ResolvedMachineConfig,
): PlaybackTransition {
  if (!state.userWantsPlay || state.mode === "live" || state.status === "afk_paused") {
    return { state, commands: [] };
  }
  if (deckId === state.standbyDeck && state.status === "playing") {
    return { state: { ...state, preloadedItemId: null }, commands: [] };
  }
  return scheduleReconnect(state, nowMonoMs, randomUnit, code, cfg);
}

export function handleTick(
  state: PlaybackState,
  nowMonoMs: number,
  serverUtcMs: number,
  randomUnit: number,
  cfg: ResolvedMachineConfig,
): PlaybackTransition {
  const next: PlaybackState = { ...state, lastTickMonoMs: nowMonoMs, lastServerNowUtcMs: serverUtcMs };
  const inactive =
    next.mode === "live" ||
    !next.userWantsPlay ||
    !next.audioUnlocked ||
    next.status === "idle" ||
    next.status === "unlocking" ||
    next.status === "afk_paused" ||
    next.status === "error";
  if (inactive) {
    return { state: next, commands: [] };
  }
  if (next.status === "reconnecting") {
    if (next.nextReconnectMonoMs !== null && nowMonoMs >= next.nextReconnectMonoMs) {
      return startActiveTimelineSync({ ...next, nextReconnectMonoMs: null, stallStartedMonoMs: null }, serverUtcMs, nowMonoMs);
    }
    return { state: next, commands: [] };
  }
  if (next.status === "stalled") {
    return scheduleReconnect(next, nowMonoMs, randomUnit, "stall_timeout", cfg);
  }
  return evaluatePlayingTick(next, nowMonoMs, serverUtcMs, cfg);
}

export function handleTransitionCompleted(
  state: PlaybackState,
  newActiveDeck: DeckId,
  itemId: string,
  nowMonoMs: number,
): PlaybackTransition {
  return completeDeckTransition(state, newActiveDeck, itemId, nowMonoMs);
}

export function handleWakeOrOnline(
  state: PlaybackState,
  reason: "visibility_visible" | "network_online",
  nowMonoMs: number,
): PlaybackTransition {
  const commands: PlaybackCommand[] = [
    { type: "resync_clock", reason },
    { type: "request_timeline_refresh", channelId: state.channelId, reason: "wake_resync" },
  ];
  let next: PlaybackState = { ...state, lastRefreshRequestedMonoMs: nowMonoMs };
  const canRecover = next.mode === "auto-dj" && next.userWantsPlay && next.audioUnlocked;
  const broken = next.status === "stalled" || next.status === "reconnecting" || next.status === "error";
  if (!canRecover || !broken) {
    return { state: next, commands };
  }
  if (next.nextReconnectMonoMs !== null) {
    commands.push({ type: "cancel_reconnect" });
  }
  next = { ...next, status: "buffering", reconnectAttempt: 0, nextReconnectMonoMs: null, stallStartedMonoMs: null, errorCode: null };
  if (next.lastServerNowUtcMs !== null) {
    const synced = startActiveTimelineSync(next, next.lastServerNowUtcMs, nowMonoMs);
    return { state: synced.state, commands: [...commands, ...synced.commands] };
  }
  return { state: next, commands };
}

export function handleExitLiveOverride(
  state: PlaybackState,
  serverUtcMs: number,
  nowMonoMs: number,
): PlaybackTransition {
  const base: PlaybackState = {
    ...state,
    mode: "auto-dj",
    currentItemId: null,
    preloadedItemId: null,
    transitionTargetItemId: null,
    transitionStartedAtMonoMs: null,
    lastServerNowUtcMs: serverUtcMs,
    lastRefreshRequestedMonoMs: nowMonoMs,
  };
  const synced = startActiveTimelineSync(base, serverUtcMs, nowMonoMs);
  const hasRefresh = synced.commands.some((c) => c.type === "request_timeline_refresh");
  const commands = hasRefresh
    ? synced.commands
    : [{ type: "request_timeline_refresh" as const, channelId: base.channelId, reason: "live_exit" as const }, ...synced.commands];
  const active = synced.state.userWantsPlay && synced.state.audioUnlocked;
  return { state: active ? synced.state : { ...synced.state, status: "idle" }, commands };
}
