/**
 * Pure multi-tab single-owner `BroadcastChannel` leadership and smooth
 * crossfade handoff state machine.
 */
import { toSafeIntegerMs } from "../clock/serverClock";

/** Leadership role of the current browser tab. */
export type TabRole = "follower" | "leader" | "yielding";

/** Configuration for multi-tab single-owner coordination. */
export interface TabOwnershipConfig {
  /** Lease timeout (ms) before a silent leader is considered dead (default `5_000`). */
  readonly leaseTimeoutMs?: number;
  /** Interval (ms) between leader heartbeats (default `1_500`). */
  readonly heartbeatIntervalMs?: number;
  /** Smooth crossfade handoff duration (ms) when yielding or claiming (default `300`). */
  readonly handoffFadeMs?: number;
}

/** Resolved non-optional configuration values for tab ownership. */
export interface ResolvedTabOwnershipConfig {
  readonly leaseTimeoutMs: number;
  readonly heartbeatIntervalMs: number;
  readonly handoffFadeMs: number;
}

/** Wire payload exchanged over `BroadcastChannel` between tabs. */
export interface TabChannelMessage {
  readonly type: "tab_claim" | "tab_heartbeat" | "tab_release";
  readonly tabId: string;
  readonly claimSeq: number;
  readonly sentAtMonoMs: number;
}

/** Immutable state snapshot for multi-tab single-owner coordination. */
export interface TabOwnershipState {
  readonly tabId: string;
  readonly role: TabRole;
  readonly ownerTabId: string | null;
  readonly claimSeq: number;
  readonly highestSeenSeq: number;
  readonly lastHeartbeatMonoMs: number | null;
  readonly ownerLastSeenMonoMs: number | null;
  readonly handoffEndsAtMonoMs: number | null;
  readonly config: ResolvedTabOwnershipConfig;
}

/** Input events processed by {@link reduceTabOwnership}. */
export type TabOwnershipEvent =
  | { readonly type: "claim"; readonly nowMonoMs: number }
  | { readonly type: "heartbeat"; readonly nowMonoMs: number }
  | { readonly type: "peer_claim"; readonly peerTabId: string; readonly peerClaimSeq: number; readonly nowMonoMs: number }
  | { readonly type: "peer_heartbeat"; readonly peerTabId: string; readonly peerClaimSeq: number; readonly nowMonoMs: number }
  | { readonly type: "peer_release"; readonly peerTabId: string; readonly peerClaimSeq: number; readonly nowMonoMs: number }
  | { readonly type: "release"; readonly nowMonoMs: number }
  | { readonly type: "tick"; readonly nowMonoMs: number };

/** Side-effect commands emitted by {@link reduceTabOwnership}. */
export type TabOwnershipCommand =
  | { readonly type: "broadcast"; readonly message: TabChannelMessage }
  | { readonly type: "start_playback_fade_in"; readonly fadeMs: number }
  | { readonly type: "fade_out_and_pause"; readonly fadeMs: number; readonly reason: "peer_claimed"; readonly newOwnerTabId: string }
  | { readonly type: "pause_playback_immediate" }
  | { readonly type: "owner_lease_expired"; readonly expiredTabId: string }
  | { readonly type: "owner_released"; readonly releasedTabId: string };

/** Transition result returned by {@link reduceTabOwnership}. */
export interface TabOwnershipTransition {
  readonly state: TabOwnershipState;
  readonly commands: readonly TabOwnershipCommand[];
}

function resolveTabConfig(config: TabOwnershipConfig = {}): ResolvedTabOwnershipConfig {
  const leaseTimeoutMs = toSafeIntegerMs(config.leaseTimeoutMs ?? 5_000, "leaseTimeoutMs");
  const heartbeatIntervalMs = toSafeIntegerMs(config.heartbeatIntervalMs ?? 1_500, "heartbeatIntervalMs");
  const handoffFadeMs = toSafeIntegerMs(config.handoffFadeMs ?? 300, "handoffFadeMs");
  if (leaseTimeoutMs <= 0 || heartbeatIntervalMs <= 0 || handoffFadeMs < 0) {
    throw new RangeError("leaseTimeoutMs and heartbeatIntervalMs must be > 0; handoffFadeMs >= 0");
  }
  return { leaseTimeoutMs, heartbeatIntervalMs, handoffFadeMs };
}

/** Creates an initial follower {@link TabOwnershipState} for `tabId`. */
export function createTabOwnershipState(
  tabId: string,
  config: TabOwnershipConfig = {},
): TabOwnershipState {
  if (tabId.trim().length === 0) {
    throw new RangeError("tabId must be non-empty");
  }
  return {
    tabId,
    role: "follower",
    ownerTabId: null,
    claimSeq: 0,
    highestSeenSeq: 0,
    lastHeartbeatMonoMs: null,
    ownerLastSeenMonoMs: null,
    handoffEndsAtMonoMs: null,
    config: resolveTabConfig(config),
  };
}

function peerWinsTieBreak(state: TabOwnershipState, peerTabId: string, peerClaimSeq: number): boolean {
  if (peerClaimSeq !== state.claimSeq) {
    return peerClaimSeq > state.claimSeq;
  }
  return peerTabId > state.tabId;
}

function handleTabClaim(state: TabOwnershipState, nowMonoMs: number): TabOwnershipTransition {
  const nextSeq = Math.max(state.claimSeq, state.highestSeenSeq) + 1;
  const fadeMs = state.ownerTabId !== null && state.ownerTabId !== state.tabId ? state.config.handoffFadeMs : 0;
  return {
    state: {
      ...state,
      role: "leader",
      ownerTabId: state.tabId,
      claimSeq: nextSeq,
      highestSeenSeq: nextSeq,
      lastHeartbeatMonoMs: nowMonoMs,
      ownerLastSeenMonoMs: nowMonoMs,
      handoffEndsAtMonoMs: null,
    },
    commands: [
      { type: "broadcast", message: { type: "tab_claim", tabId: state.tabId, claimSeq: nextSeq, sentAtMonoMs: nowMonoMs } },
      { type: "start_playback_fade_in", fadeMs },
    ],
  };
}

function handlePeerClaimOrHeartbeat(
  state: TabOwnershipState,
  peerTabId: string,
  peerClaimSeq: number,
  nowMonoMs: number,
): TabOwnershipTransition {
  if (peerTabId === state.tabId) {
    return { state, commands: [] };
  }
  const highestSeenSeq = Math.max(state.highestSeenSeq, peerClaimSeq);
  if (state.role === "leader" && peerWinsTieBreak(state, peerTabId, peerClaimSeq)) {
    return {
      state: {
        ...state,
        role: "yielding",
        ownerTabId: peerTabId,
        highestSeenSeq,
        ownerLastSeenMonoMs: nowMonoMs,
        handoffEndsAtMonoMs: nowMonoMs + state.config.handoffFadeMs,
      },
      commands: [
        { type: "fade_out_and_pause", fadeMs: state.config.handoffFadeMs, reason: "peer_claimed", newOwnerTabId: peerTabId },
      ],
    };
  }
  if (state.role === "leader") {
    return { state: { ...state, highestSeenSeq }, commands: [] };
  }
  return {
    state: { ...state, ownerTabId: peerTabId, highestSeenSeq, ownerLastSeenMonoMs: nowMonoMs },
    commands: [],
  };
}

function handlePeerRelease(
  state: TabOwnershipState,
  peerTabId: string,
  peerClaimSeq: number,
): TabOwnershipTransition {
  if (peerTabId === state.tabId) {
    return { state, commands: [] };
  }
  const highestSeenSeq = Math.max(state.highestSeenSeq, peerClaimSeq);
  if (state.role === "follower" && state.ownerTabId === peerTabId) {
    return {
      state: { ...state, ownerTabId: null, ownerLastSeenMonoMs: null, highestSeenSeq },
      commands: [{ type: "owner_released", releasedTabId: peerTabId }],
    };
  }
  return { state: { ...state, highestSeenSeq }, commands: [] };
}

function handleTabTick(state: TabOwnershipState, nowMonoMs: number): TabOwnershipTransition {
  if (state.role === "yielding" && state.handoffEndsAtMonoMs !== null && nowMonoMs >= state.handoffEndsAtMonoMs) {
    return { state: { ...state, role: "follower", handoffEndsAtMonoMs: null }, commands: [{ type: "pause_playback_immediate" }] };
  }
  if (
    state.role === "leader" &&
    state.lastHeartbeatMonoMs !== null &&
    nowMonoMs - state.lastHeartbeatMonoMs >= state.config.heartbeatIntervalMs
  ) {
    return {
      state: { ...state, lastHeartbeatMonoMs: nowMonoMs },
      commands: [{ type: "broadcast", message: { type: "tab_heartbeat", tabId: state.tabId, claimSeq: state.claimSeq, sentAtMonoMs: nowMonoMs } }],
    };
  }
  if (
    state.role === "follower" &&
    state.ownerTabId !== null &&
    state.ownerLastSeenMonoMs !== null &&
    nowMonoMs - state.ownerLastSeenMonoMs >= state.config.leaseTimeoutMs
  ) {
    const expiredTabId = state.ownerTabId;
    return {
      state: { ...state, ownerTabId: null, ownerLastSeenMonoMs: null },
      commands: [{ type: "owner_lease_expired", expiredTabId }],
    };
  }
  return { state, commands: [] };
}

function handleTabRelease(state: TabOwnershipState, nowMonoMs: number): TabOwnershipTransition {
  if (state.role === "leader") {
    return {
      state: { ...state, role: "follower", ownerTabId: null, handoffEndsAtMonoMs: null },
      commands: [
        { type: "broadcast", message: { type: "tab_release", tabId: state.tabId, claimSeq: state.claimSeq, sentAtMonoMs: nowMonoMs } },
        { type: "pause_playback_immediate" },
      ],
    };
  }
  if (state.role === "yielding") {
    return { state: { ...state, role: "follower", handoffEndsAtMonoMs: null }, commands: [{ type: "pause_playback_immediate" }] };
  }
  return { state, commands: [] };
}

/** Pure deterministic reducer for single-owner multi-tab playback coordination. */
export function reduceTabOwnership(state: TabOwnershipState, event: TabOwnershipEvent): TabOwnershipTransition {
  const nowMonoMs = toSafeIntegerMs(event.nowMonoMs, "nowMonoMs");
  switch (event.type) {
    case "claim":
      return handleTabClaim(state, nowMonoMs);
    case "heartbeat":
      if (state.role !== "leader") {
        return { state, commands: [] };
      }
      return {
        state: { ...state, lastHeartbeatMonoMs: nowMonoMs },
        commands: [{ type: "broadcast", message: { type: "tab_heartbeat", tabId: state.tabId, claimSeq: state.claimSeq, sentAtMonoMs: nowMonoMs } }],
      };
    case "peer_claim":
    case "peer_heartbeat":
      return handlePeerClaimOrHeartbeat(state, event.peerTabId, toSafeIntegerMs(event.peerClaimSeq, "peerClaimSeq"), nowMonoMs);
    case "peer_release":
      return handlePeerRelease(state, event.peerTabId, toSafeIntegerMs(event.peerClaimSeq, "peerClaimSeq"));
    case "release":
      return handleTabRelease(state, nowMonoMs);
    case "tick":
      return handleTabTick(state, nowMonoMs);
  }
}
