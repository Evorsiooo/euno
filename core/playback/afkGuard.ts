/**
 * Pure AFK idle listening prompt state machine ("Are you still listening?").
 */
import { toSafeIntegerMs } from "../clock/serverClock";

/** Configuration for the optional AFK idle listening prompt. */
export interface AfkGuardConfig {
  /** Whether the idle prompt and auto-pause guard is active. */
  readonly enabled: boolean;
  /** Idle listening duration (ms) before emitting the confirmation prompt. */
  readonly idlePromptAfterMs: number;
  /** Grace duration (ms) after prompt emission before auto-pausing playback. */
  readonly autoPauseAfterPromptMs: number;
}

/** Immutable state snapshot for the AFK idle prompt guard. */
export interface AfkGuardState {
  readonly config: AfkGuardConfig;
  readonly isPlaying: boolean;
  readonly lastActivityMonoMs: number;
  readonly promptActive: boolean;
  readonly promptEmittedAtMonoMs: number | null;
  readonly autoPaused: boolean;
}

/** Input events for {@link reduceAfkGuard}. */
export type AfkGuardEvent =
  | { readonly type: "activity"; readonly nowMonoMs: number }
  | { readonly type: "playback_started"; readonly nowMonoMs: number }
  | { readonly type: "playback_stopped"; readonly nowMonoMs: number }
  | { readonly type: "tick"; readonly nowMonoMs: number }
  | { readonly type: "user_confirm"; readonly nowMonoMs: number }
  | { readonly type: "update_config"; readonly config: AfkGuardConfig; readonly nowMonoMs: number };

/** Pure side-effect intents emitted by {@link reduceAfkGuard}. */
export type AfkGuardEffect =
  | { readonly type: "emit_afk_prompt"; readonly idleForMs: number }
  | { readonly type: "dismiss_afk_prompt" }
  | { readonly type: "auto_pause_playback"; readonly idleForMs: number }
  | { readonly type: "resume_after_afk" };

/** Transition result returned by {@link reduceAfkGuard}. */
export interface AfkGuardTransition {
  readonly state: AfkGuardState;
  readonly effects: readonly AfkGuardEffect[];
}

function validateAfkConfig(config: AfkGuardConfig): AfkGuardConfig {
  const idleAfter = toSafeIntegerMs(config.idlePromptAfterMs, "idlePromptAfterMs");
  const pauseAfter = toSafeIntegerMs(config.autoPauseAfterPromptMs, "autoPauseAfterPromptMs");
  if (idleAfter <= 0 || pauseAfter <= 0) {
    throw new RangeError("idlePromptAfterMs and autoPauseAfterPromptMs must be > 0");
  }
  return { enabled: config.enabled, idlePromptAfterMs: idleAfter, autoPauseAfterPromptMs: pauseAfter };
}

/** Creates an initial {@link AfkGuardState} anchored at `nowMonoMs`. */
export function createAfkGuardState(config: AfkGuardConfig, nowMonoMs = 0): AfkGuardState {
  return {
    config: validateAfkConfig(config),
    isPlaying: false,
    lastActivityMonoMs: toSafeIntegerMs(nowMonoMs, "nowMonoMs"),
    promptActive: false,
    promptEmittedAtMonoMs: null,
    autoPaused: false,
  };
}

function handleAfkTick(state: AfkGuardState, nowMonoMs: number): AfkGuardTransition {
  if (!state.config.enabled || !state.isPlaying || state.autoPaused) {
    return { state, effects: [] };
  }
  const idleForMs = nowMonoMs - state.lastActivityMonoMs;
  if (!state.promptActive) {
    if (idleForMs < state.config.idlePromptAfterMs) {
      return { state, effects: [] };
    }
    return {
      state: { ...state, promptActive: true, promptEmittedAtMonoMs: nowMonoMs },
      effects: [{ type: "emit_afk_prompt", idleForMs }],
    };
  }
  if (
    state.promptEmittedAtMonoMs !== null &&
    nowMonoMs - state.promptEmittedAtMonoMs >= state.config.autoPauseAfterPromptMs
  ) {
    return {
      state: { ...state, promptActive: false, promptEmittedAtMonoMs: null, autoPaused: true, isPlaying: false },
      effects: [{ type: "auto_pause_playback", idleForMs }],
    };
  }
  return { state, effects: [] };
}

function handleAfkActivity(state: AfkGuardState, nowMonoMs: number): AfkGuardTransition {
  const effects: AfkGuardEffect[] = state.promptActive ? [{ type: "dismiss_afk_prompt" }] : [];
  return {
    state: {
      ...state,
      lastActivityMonoMs: nowMonoMs,
      promptActive: false,
      promptEmittedAtMonoMs: null,
    },
    effects,
  };
}

function handleAfkUserConfirm(state: AfkGuardState, nowMonoMs: number): AfkGuardTransition {
  const effects: AfkGuardEffect[] = state.promptActive ? [{ type: "dismiss_afk_prompt" }] : [];
  if (state.autoPaused) {
    effects.push({ type: "resume_after_afk" });
  }
  return {
    state: {
      ...state,
      lastActivityMonoMs: nowMonoMs,
      promptActive: false,
      promptEmittedAtMonoMs: null,
      autoPaused: false,
      isPlaying: state.autoPaused ? true : state.isPlaying,
    },
    effects,
  };
}

function handleAfkUpdateConfig(
  state: AfkGuardState,
  newConfig: AfkGuardConfig,
  nowMonoMs: number,
): AfkGuardTransition {
  const config = validateAfkConfig(newConfig);
  const dismiss = !config.enabled && state.promptActive;
  return {
    state: {
      ...state,
      config,
      lastActivityMonoMs: nowMonoMs,
      promptActive: config.enabled ? state.promptActive : false,
      promptEmittedAtMonoMs: config.enabled ? state.promptEmittedAtMonoMs : null,
    },
    effects: dismiss ? [{ type: "dismiss_afk_prompt" }] : [],
  };
}

type AfkHandlerMap = {
  readonly [K in AfkGuardEvent["type"]]: (
    state: AfkGuardState,
    event: Extract<AfkGuardEvent, { readonly type: K }>,
    nowMonoMs: number,
  ) => AfkGuardTransition;
};

const AFK_HANDLERS: AfkHandlerMap = {
  activity: (s, _e, now) => handleAfkActivity(s, now),
  playback_started: (s, _e, now) => ({
    state: { ...s, isPlaying: true, lastActivityMonoMs: now, autoPaused: false },
    effects: [],
  }),
  playback_stopped: (s) => ({
    state: { ...s, isPlaying: false, promptActive: false, promptEmittedAtMonoMs: null },
    effects: s.promptActive ? [{ type: "dismiss_afk_prompt" }] : [],
  }),
  tick: (s, _e, now) => handleAfkTick(s, now),
  user_confirm: (s, _e, now) => handleAfkUserConfirm(s, now),
  update_config: (s, e, now) => handleAfkUpdateConfig(s, e.config, now),
};

/** Pure deterministic reducer advancing {@link AfkGuardState}. */
export function reduceAfkGuard(state: AfkGuardState, event: AfkGuardEvent): AfkGuardTransition {
  const nowMonoMs = toSafeIntegerMs(event.nowMonoMs, "nowMonoMs");
  const handler = AFK_HANDLERS[event.type] as (
    s: AfkGuardState,
    e: AfkGuardEvent,
    now: number,
  ) => AfkGuardTransition;
  return handler(state, event, nowMonoMs);
}
