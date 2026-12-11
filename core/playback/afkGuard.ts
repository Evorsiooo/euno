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

/**
 * What the listener wants, as the playback machine records it
 * (`PlaybackState.intent`). The machine is the only owner of these two
 * flags; the guard reads them on every tick and keeps no copy.
 */
export interface AfkListenerIntent {
  readonly wantsPlay: boolean;
  readonly afkPaused: boolean;
}

/** Immutable state of the AFK idle guard. */
export interface AfkGuardState {
  readonly config: AfkGuardConfig;
  /** The idle clock runs only while the listener is listening; it restarts when listening starts. */
  readonly lastActivityMonoMs: number;
  /** When the prompt was shown, or `null` while none is showing. */
  readonly promptEmittedAtMonoMs: number | null;
}

/** Input events for {@link reduceAfkGuard}. */
export type AfkGuardEvent =
  | { readonly type: "activity"; readonly nowMonoMs: number }
  | { readonly type: "tick"; readonly nowMonoMs: number; readonly intent: AfkListenerIntent }
  | { readonly type: "user_confirm"; readonly nowMonoMs: number; readonly intent: AfkListenerIntent }
  | { readonly type: "update_config"; readonly config: AfkGuardConfig; readonly nowMonoMs: number };

/**
 * Pure side-effect intents emitted by {@link reduceAfkGuard}. The host turns
 * `auto_pause_playback` into the machine event `afk_pause` and
 * `resume_after_afk` into `afk_resume`.
 */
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
    lastActivityMonoMs: toSafeIntegerMs(nowMonoMs, "nowMonoMs"),
    promptEmittedAtMonoMs: null,
  };
}

function dismissIfShowing(state: AfkGuardState): readonly AfkGuardEffect[] {
  return state.promptEmittedAtMonoMs !== null ? [{ type: "dismiss_afk_prompt" }] : [];
}

/**
 * The host must tick on its usual schedule even while the listener is paused or stopped: those ticks
 * keep the idle clock at "now", so a long pause never counts as idle time.
 */
function handleAfkTick(state: AfkGuardState, nowMonoMs: number, intent: AfkListenerIntent): AfkGuardTransition {
  const listening = intent.wantsPlay && !intent.afkPaused;
  if (!state.config.enabled || !listening) {
    // Nothing to guard: drop any prompt and keep the idle clock at "now".
    return {
      state: { ...state, lastActivityMonoMs: nowMonoMs, promptEmittedAtMonoMs: null },
      effects: dismissIfShowing(state),
    };
  }
  const idleForMs = nowMonoMs - state.lastActivityMonoMs;
  if (state.promptEmittedAtMonoMs === null) {
    if (idleForMs < state.config.idlePromptAfterMs) {
      return { state, effects: [] };
    }
    return {
      state: { ...state, promptEmittedAtMonoMs: nowMonoMs },
      effects: [{ type: "emit_afk_prompt", idleForMs }],
    };
  }
  if (nowMonoMs - state.promptEmittedAtMonoMs >= state.config.autoPauseAfterPromptMs) {
    return {
      state: { ...state, promptEmittedAtMonoMs: null },
      effects: [{ type: "auto_pause_playback", idleForMs }],
    };
  }
  return { state, effects: [] };
}

function handleAfkActivity(state: AfkGuardState, nowMonoMs: number): AfkGuardTransition {
  return {
    state: { ...state, lastActivityMonoMs: nowMonoMs, promptEmittedAtMonoMs: null },
    effects: dismissIfShowing(state),
  };
}

function handleAfkUserConfirm(state: AfkGuardState, nowMonoMs: number, intent: AfkListenerIntent): AfkGuardTransition {
  const effects: AfkGuardEffect[] = [...dismissIfShowing(state)];
  if (intent.afkPaused) {
    effects.push({ type: "resume_after_afk" });
  }
  return {
    state: { ...state, lastActivityMonoMs: nowMonoMs, promptEmittedAtMonoMs: null },
    effects,
  };
}

function handleAfkUpdateConfig(
  state: AfkGuardState,
  newConfig: AfkGuardConfig,
  nowMonoMs: number,
): AfkGuardTransition {
  const config = validateAfkConfig(newConfig);
  const dismiss = !config.enabled;
  return {
    state: {
      ...state,
      config,
      lastActivityMonoMs: nowMonoMs,
      promptEmittedAtMonoMs: dismiss ? null : state.promptEmittedAtMonoMs,
    },
    effects: dismiss ? dismissIfShowing(state) : [],
  };
}

/** Pure deterministic reducer advancing {@link AfkGuardState}. */
export function reduceAfkGuard(state: AfkGuardState, event: AfkGuardEvent): AfkGuardTransition {
  const nowMonoMs = toSafeIntegerMs(event.nowMonoMs, "nowMonoMs");
  switch (event.type) {
    case "activity":
      return handleAfkActivity(state, nowMonoMs);
    case "tick":
      return handleAfkTick(state, nowMonoMs, event.intent);
    case "user_confirm":
      return handleAfkUserConfirm(state, nowMonoMs, event.intent);
    case "update_config":
      return handleAfkUpdateConfig(state, event.config, nowMonoMs);
  }
}
