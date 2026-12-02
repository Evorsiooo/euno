/**
 * Pure deterministic dual-deck playback state machine (`A` <-> `B`).
 *
 * Manages user-gesture audio unlock, timeline lookahead preloading, smooth
 * crossfade handoffs, live broadcast overrides, zombie/stall detection,
 * jittered exponential-backoff reconnects, and wake/online recovery.
 */
import { type DriftServoConfig } from "./driftServo";
import {
  computeReconnectDelayMs,
  handleAudioUnlocked,
  handleDeckError,
  handleDeckProgress,
  handleDeckReady,
  handleExitLiveOverride,
  handleGestureOrPlay,
  handleLoadTimeline,
  handleTick,
  handleTransitionCompleted,
  handleWakeOrOnline,
} from "./dualDeckHandlers";
import {
  pauseBothDecks,
  type PlaybackTransition,
  type ResolvedMachineConfig,
} from "./dualDeckHelpers";
import {
  type BrowserEngineProfile,
  type DeckId,
  type DeckSnapshot,
  type PlaybackEvent,
  type PlaybackState,
} from "./types";

export { computeReconnectDelayMs, type PlaybackTransition };

/** Exponential-backoff reconnect configuration. */
export interface ReconnectConfig {
  /** Initial reconnect delay in integer ms (default `1_000`). */
  readonly baseDelayMs?: number;
  /** Maximum reconnect delay cap in integer ms (default `30_000`). */
  readonly maxDelayMs?: number;
  /** Symmetric jitter ratio in `[0, 0.5]` around base delay (default `0.25`). */
  readonly jitterRatio?: number;
  /** Maximum consecutive retries before entering `"error"` (default `5`). */
  readonly maxReconnectAttempts?: number;
}

/** Configuration options for {@link reducePlaybackState}. */
export interface PlaybackMachineConfig extends ReconnectConfig {
  /** Lead time (ms) before track end to preload the next item onto standby deck. */
  readonly preloadLeadMs?: number;
  /** Default crossfade transition duration in integer ms. */
  readonly transitionDurationMs?: number;
  /** Grace period (ms) past `transitionDurationMs` before recovering a wedged crossfade (default `4_000`). */
  readonly crossfadeStallGraceMs?: number;
  /** Lead time (ms) before schedule exhaustion to request timeline refresh. */
  readonly timelineRefreshLeadMs?: number;
  /** Minimum cooldown (ms) between automatic timeline refresh requests. */
  readonly timelineRefreshCooldownMs?: number;
  /** Maximum ms without forward `mediaPositionMs` before flagging `"stalled"`. */
  readonly stallThresholdMs?: number;
  /** Optional drift servo tuning overrides. */
  readonly driftServo?: DriftServoConfig;
}

/** Input options for {@link createInitialPlaybackState}. */
export interface InitialPlaybackStateOptions {
  readonly channelId: string;
  readonly engineProfile?: BrowserEngineProfile;
}

const DEFAULT_CFG: ResolvedMachineConfig = {
  preloadLeadMs: 12_000,
  transitionDurationMs: 2_500,
  crossfadeStallGraceMs: 4_000,
  timelineRefreshLeadMs: 30_000,
  timelineRefreshCooldownMs: 10_000,
  stallThresholdMs: 8_000,
  baseDelayMs: 1_000,
  maxDelayMs: 30_000,
  jitterRatio: 0.25,
  maxReconnectAttempts: 5,
  driftServo: undefined,
};

function resolveMachineConfig(config: PlaybackMachineConfig = {}): ResolvedMachineConfig {
  return {
    preloadLeadMs: config.preloadLeadMs ?? DEFAULT_CFG.preloadLeadMs,
    transitionDurationMs: config.transitionDurationMs ?? DEFAULT_CFG.transitionDurationMs,
    crossfadeStallGraceMs: config.crossfadeStallGraceMs ?? DEFAULT_CFG.crossfadeStallGraceMs,
    timelineRefreshLeadMs: config.timelineRefreshLeadMs ?? DEFAULT_CFG.timelineRefreshLeadMs,
    timelineRefreshCooldownMs: config.timelineRefreshCooldownMs ?? DEFAULT_CFG.timelineRefreshCooldownMs,
    stallThresholdMs: config.stallThresholdMs ?? DEFAULT_CFG.stallThresholdMs,
    baseDelayMs: config.baseDelayMs ?? DEFAULT_CFG.baseDelayMs,
    maxDelayMs: config.maxDelayMs ?? DEFAULT_CFG.maxDelayMs,
    jitterRatio: config.jitterRatio ?? DEFAULT_CFG.jitterRatio,
    maxReconnectAttempts: config.maxReconnectAttempts ?? DEFAULT_CFG.maxReconnectAttempts,
    driftServo: config.driftServo,
  };
}

function createEmptyDeck(deckId: DeckId): DeckSnapshot {
  return {
    deckId,
    itemId: null,
    trackId: null,
    mediaUrl: null,
    loadedAtMonoMs: null,
    lastSeekAtMonoMs: null,
    lastProgressAtMonoMs: null,
    mediaPositionMs: 0,
    durationMs: 0,
    gain: deckId === "A" ? 1 : 0,
    playbackRate: 1,
    ready: false,
    playing: false,
  };
}

/** Creates a clean initial {@link PlaybackState} scoped to `channelId`. */
export function createInitialPlaybackState(options: InitialPlaybackStateOptions): PlaybackState {
  if (options.channelId.trim().length === 0) {
    throw new RangeError("channelId must be non-empty");
  }
  return {
    channelId: options.channelId,
    mode: "auto-dj",
    status: "idle",
    engineProfile: options.engineProfile ?? "standard",
    audioUnlocked: false,
    userWantsPlay: false,
    activeDeck: "A",
    standbyDeck: "B",
    decks: { A: createEmptyDeck("A"), B: createEmptyDeck("B") },
    timeline: [],
    currentItemId: null,
    preloadedItemId: null,
    transitionTargetItemId: null,
    transitionStartedAtMonoMs: null,
    reconnectAttempt: 0,
    nextReconnectMonoMs: null,
    lastTickMonoMs: null,
    lastServerNowUtcMs: null,
    stallStartedMonoMs: null,
    lastRefreshRequestedMonoMs: null,
    errorCode: null,
  };
}

type EventHandlerMap = {
  readonly [K in PlaybackEvent["type"]]: (
    state: PlaybackState,
    event: Extract<PlaybackEvent, { readonly type: K }>,
    cfg: ResolvedMachineConfig,
  ) => PlaybackTransition;
};

const EVENT_HANDLERS: EventHandlerMap = {
  gesture_unlock: (s, e) => handleGestureOrPlay(s, e.nowMonoMs, true),
  user_play: (s, e) => handleGestureOrPlay(s, e.nowMonoMs, false),
  audio_unlocked: (s, e) => handleAudioUnlocked(s, e.nowMonoMs),
  user_pause: (s) => pauseBothDecks(s, s.mode === "live" ? "live_override" : "idle", false),
  afk_pause: (s) => pauseBothDecks(s, "afk_paused", false),
  afk_resume: (s, e) => handleGestureOrPlay({ ...s, status: "idle" }, e.nowMonoMs, false),
  load_timeline: (s, e) => handleLoadTimeline(s, e.items, e.serverNowUtcMs, e.nowMonoMs),
  deck_ready: (s, e) => handleDeckReady(s, e.deckId, e.itemId, e.durationMs, e.nowMonoMs),
  deck_progress: (s, e) => handleDeckProgress(s, e.deckId, e.itemId, e.mediaPositionMs, e.nowMonoMs),
  deck_error: (s, e, cfg) => handleDeckError(s, e.deckId, e.nowMonoMs, e.randomUnit, e.code, cfg),
  transition_started: (s, e) => ({
    state: {
      ...s,
      status: "crossfading",
      transitionTargetItemId: e.targetItemId,
      transitionStartedAtMonoMs: e.nowMonoMs,
    },
    commands: [],
  }),
  transition_completed: (s, e) => handleTransitionCompleted(s, e.activeDeck, e.itemId, e.nowMonoMs),
  enter_live_override: (s) => {
    const paused = pauseBothDecks(s, "live_override", s.userWantsPlay);
    return { state: { ...paused.state, mode: "live" }, commands: paused.commands };
  },
  exit_live_override: (s, e) => handleExitLiveOverride(s, e.serverNowUtcMs, e.nowMonoMs),
  tick: (s, e, cfg) => handleTick(s, e.nowMonoMs, e.serverNowUtcMs, e.randomUnit, cfg),
  visibility_visible: (s, e) => handleWakeOrOnline(s, e.type, e.nowMonoMs),
  network_online: (s, e) => handleWakeOrOnline(s, e.type, e.nowMonoMs),
};

/**
 * Pure deterministic reducer advancing {@link PlaybackState} on `event` and
 * returning explicit {@link PlaybackCommand} side effects.
 */
export function reducePlaybackState(
  state: PlaybackState,
  event: PlaybackEvent,
  config: PlaybackMachineConfig = {},
): PlaybackTransition {
  const cfg = resolveMachineConfig(config);
  const handler = EVENT_HANDLERS[event.type] as (
    s: PlaybackState,
    e: PlaybackEvent,
    c: ResolvedMachineConfig,
  ) => PlaybackTransition;
  return handler(state, event, cfg);
}
