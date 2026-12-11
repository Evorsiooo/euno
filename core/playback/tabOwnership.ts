/**
 * Pure single-owner rule for several tabs of the same station: only one tab
 * makes sound. Who owns it is decided by the browser's Web Locks API (one
 * lock per station; the tab that holds it owns playback), so there are no
 * heartbeats, lease timers or elections here. `BroadcastChannel` carries one
 * message only, "I took over", so the old owner can start its fade-out at
 * once.
 *
 * This file is the decision logic. `tabOwnershipDriver.ts` connects it to
 * `navigator.locks` and `BroadcastChannel`.
 *
 * Where Web Locks is not available the tab does not take part in ownership
 * and plays on its own (role `standalone`); it never goes silent for lack of
 * ownership. Cost: two tabs open in such a browser may both be heard
 * (ADR 0001, decision 7).
 */
import { toSafeIntegerMs } from "../clock/serverClock";

/**
 * Starting value for the fade (ms) when playback moves between tabs. A
 * tuning guess, not validated on real devices; stations change it in the
 * `tabOwnership` settings.
 */
export const DEFAULT_TAB_HANDOFF_FADE_MS = 300;

/**
 * - `follower`: not playing; another tab may own playback.
 * - `claiming`: asked for the lock, waiting for it.
 * - `leader`: holds the lock; this tab makes the sound.
 * - `yielding`: lost the lock; fading out before it pauses.
 * - `standalone`: Web Locks is unavailable; plays on its own.
 */
export type TabRole = "follower" | "claiming" | "leader" | "yielding" | "standalone";

/** Settings for tab ownership. */
export interface TabOwnershipConfig {
  /** Fade (ms) when playback moves between tabs. `0` cuts at once. */
  readonly handoffFadeMs: number;
}

/** The one message tabs send each other over `BroadcastChannel`. */
export interface TabChannelMessage {
  readonly type: "tab_claim";
  readonly tabId: string;
}

/** Immutable state for one tab. */
export interface TabOwnershipState {
  readonly tabId: string;
  readonly role: TabRole;
  /** The tab known to own playback, if any (from claim messages). */
  readonly ownerTabId: string | null;
  readonly config: TabOwnershipConfig;
}

/** Input events processed by {@link reduceTabOwnership}. */
export type TabOwnershipEvent =
  /** This tab wants to make sound (the listener pressed play). */
  | { readonly type: "claim" }
  /** The browser granted this tab the lock. */
  | { readonly type: "lock_granted" }
  /** The lock was taken from this tab, or the lock request was cancelled. */
  | { readonly type: "lock_lost" }
  /** A claim message from another tab arrived. */
  | { readonly type: "peer_claim"; readonly peerTabId: string }
  /** The fade ordered by `fade_out_and_pause` finished. */
  | { readonly type: "fade_done" }
  /** This tab stops playing (pause, tab closing). */
  | { readonly type: "release" }
  /** Web Locks is missing or the lock request failed. */
  | { readonly type: "locks_unavailable" };

/** Side effects for the host or the driver to carry out. */
export type TabOwnershipCommand =
  | { readonly type: "request_lock" }
  | { readonly type: "release_lock" }
  | { readonly type: "broadcast"; readonly message: TabChannelMessage }
  | { readonly type: "start_playback_fade_in"; readonly fadeMs: number }
  | { readonly type: "fade_out_and_pause"; readonly fadeMs: number; readonly newOwnerTabId: string | null }
  | { readonly type: "pause_playback_immediate" };

/** Transition result returned by {@link reduceTabOwnership}. */
export interface TabOwnershipTransition {
  readonly state: TabOwnershipState;
  readonly commands: readonly TabOwnershipCommand[];
}

/** Creates an initial follower state for `tabId`. */
export function createTabOwnershipState(tabId: string, config: TabOwnershipConfig): TabOwnershipState {
  if (tabId.trim().length === 0) {
    throw new RangeError("tabId must be non-empty");
  }
  const handoffFadeMs = toSafeIntegerMs(config.handoffFadeMs, "handoffFadeMs");
  if (handoffFadeMs < 0) {
    throw new RangeError("handoffFadeMs must be >= 0");
  }
  return { tabId, role: "follower", ownerTabId: null, config: { handoffFadeMs } };
}

/** Whether this tab may make sound now. */
export function mayPlay(state: TabOwnershipState): boolean {
  return state.role === "leader" || state.role === "standalone" || state.role === "yielding";
}

/** The lock is gone while this tab was making sound: fade out, then pause. */
function yieldTo(state: TabOwnershipState, newOwnerTabId: string | null): TabOwnershipTransition {
  const ownerTabId = newOwnerTabId ?? (state.ownerTabId === state.tabId ? null : state.ownerTabId);
  if (state.config.handoffFadeMs === 0) {
    return {
      state: { ...state, role: "follower", ownerTabId },
      commands: [{ type: "pause_playback_immediate" }],
    };
  }
  return {
    state: { ...state, role: "yielding", ownerTabId },
    commands: [{ type: "fade_out_and_pause", fadeMs: state.config.handoffFadeMs, newOwnerTabId: ownerTabId }],
  };
}

function onClaim(state: TabOwnershipState): TabOwnershipTransition {
  switch (state.role) {
    case "standalone":
      return { state, commands: [{ type: "start_playback_fade_in", fadeMs: 0 }] };
    case "follower":
    case "yielding":
      return { state: { ...state, role: "claiming" }, commands: [{ type: "request_lock" }] };
    case "claiming":
    case "leader":
      return { state, commands: [] };
  }
}

function onLockGranted(state: TabOwnershipState): TabOwnershipTransition {
  if (state.role !== "claiming") {
    // A grant nobody is waiting for (the claim was withdrawn): give the lock back.
    return { state, commands: [{ type: "release_lock" }] };
  }
  const fadeMs = state.ownerTabId !== null && state.ownerTabId !== state.tabId ? state.config.handoffFadeMs : 0;
  return {
    state: { ...state, role: "leader", ownerTabId: state.tabId },
    commands: [
      { type: "broadcast", message: { type: "tab_claim", tabId: state.tabId } },
      { type: "start_playback_fade_in", fadeMs },
    ],
  };
}

function onLockLost(state: TabOwnershipState): TabOwnershipTransition {
  switch (state.role) {
    case "leader":
      return yieldTo(state, null);
    case "claiming":
      // Another tab took the lock before this one made a sound.
      return { state: { ...state, role: "follower" }, commands: [] };
    default:
      return { state, commands: [] };
  }
}

function onPeerClaim(state: TabOwnershipState, peerTabId: string): TabOwnershipTransition {
  if (peerTabId === state.tabId || state.role === "standalone") {
    return { state, commands: [] };
  }
  if (state.role === "leader") {
    // The lock is about to be taken from this tab; start fading now.
    return yieldTo(state, peerTabId);
  }
  return { state: { ...state, ownerTabId: peerTabId }, commands: [] };
}

function onRelease(state: TabOwnershipState): TabOwnershipTransition {
  switch (state.role) {
    case "leader":
    case "yielding":
      return {
        state: { ...state, role: "follower", ownerTabId: state.ownerTabId === state.tabId ? null : state.ownerTabId },
        commands: [{ type: "release_lock" }, { type: "pause_playback_immediate" }],
      };
    case "claiming":
      return { state: { ...state, role: "follower" }, commands: [{ type: "release_lock" }] };
    case "standalone":
      return { state, commands: [{ type: "pause_playback_immediate" }] };
    case "follower":
      return { state, commands: [] };
  }
}

/** Pure deterministic reducer for single-owner multi-tab playback. */
export function reduceTabOwnership(state: TabOwnershipState, event: TabOwnershipEvent): TabOwnershipTransition {
  switch (event.type) {
    case "claim":
      return onClaim(state);
    case "lock_granted":
      return onLockGranted(state);
    case "lock_lost":
      return onLockLost(state);
    case "peer_claim":
      return onPeerClaim(state, event.peerTabId);
    case "fade_done":
      return state.role === "yielding"
        ? { state: { ...state, role: "follower" }, commands: [{ type: "pause_playback_immediate" }] }
        : { state, commands: [] };
    case "release":
      return onRelease(state);
    case "locks_unavailable":
      return state.role === "leader" || state.role === "yielding"
        ? { state: { ...state, role: "standalone" }, commands: [] }
        : { state: { ...state, role: "standalone" }, commands: state.role === "claiming" ? [{ type: "start_playback_fade_in", fadeMs: 0 }] : [] };
  }
}
