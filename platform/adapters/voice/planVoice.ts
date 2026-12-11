import type { VoiceBudgetState, VoiceProviderId } from "../../contracts";

export interface VoicePlanInput {
  /** Provider ids in admin priority order, best first. */
  readonly priority: readonly VoiceProviderId[];
  readonly states: Readonly<Record<VoiceProviderId, VoiceBudgetState>>;
  /** Provider the show is on now, or `null` before it starts. */
  readonly activeProviderId: VoiceProviderId | null;
  /** Providers already used in this show. Never switched back to. */
  readonly usedProviderIds: readonly VoiceProviderId[];
  /** Admin setting. Off means the active provider is kept until its own limit stops it. */
  readonly autoSwitch: boolean;
  /**
   * Admin setting (default on). Off means listeners are never paused for budget:
   * voice keeps going until the provider itself stops it.
   */
  readonly pauseListenersWhenExhausted?: boolean;
}

export type VoicePlanAction = "start" | "stay" | "prepare" | "switch";

export interface VoicePlan {
  readonly action: VoicePlanAction;
  /** Provider to use now. `null` only when no provider is configured. */
  readonly activeProviderId: VoiceProviderId | null;
  /**
   * `prepare`: the provider to pre-warm. `switch`: the provider being left
   * (`activeProviderId` is already the new one). Otherwise `null`.
   */
  readonly backupProviderId: VoiceProviderId | null;
  /**
   * True when listeners get "live voice paused": the provider in use has no
   * budget left. Hosts and co-hosts are never cut. With `autoSwitch` off
   * (protection off) this stays false, so the admin spends deliberately.
   */
  readonly listenersPaused: boolean;
}

const HAS_ROOM: ReadonlySet<VoiceBudgetState> = new Set(["ok", "prepare"]);

function stateOf(input: VoicePlanInput, id: VoiceProviderId): VoiceBudgetState {
  // A provider with no budget answer is treated as full, so it is never chosen blindly.
  return input.states[id] ?? "exhausted";
}

function firstWithRoom(input: VoicePlanInput, skip: ReadonlySet<VoiceProviderId>): VoiceProviderId | null {
  return input.priority.find((id) => !skip.has(id) && HAS_ROOM.has(stateOf(input, id))) ?? null;
}

function planStart(input: VoicePlanInput): VoicePlan {
  const withRoom = firstWithRoom(input, new Set());
  if (withRoom !== null) {
    return { action: "start", activeProviderId: withRoom, backupProviderId: null, listenersPaused: false };
  }
  // Nothing has room: the DJ still goes on the best provider (its own limit is the hard stop).
  const fallback =
    input.priority.find((id) => stateOf(input, id) !== "exhausted") ?? input.priority[0] ?? null;
  const paused = fallback === null || stateOf(input, fallback) === "exhausted";
  return { action: "start", activeProviderId: fallback, backupProviderId: null, listenersPaused: paused };
}

/**
 * Decides which voice provider a live show uses, and when to prepare or
 * switch. Pure: all state comes in as arguments (ADR 0003, decision 7).
 * `usedProviderIds` means "was the active provider", not "was pre-warmed".
 */
export function planVoice(input: VoicePlanInput): VoicePlan {
  const plan = planVoiceUnpaused(input);
  return input.pauseListenersWhenExhausted === false && plan.listenersPaused ? { ...plan, listenersPaused: false } : plan;
}

function planVoiceUnpaused(input: VoicePlanInput): VoicePlan {
  const active = input.activeProviderId;
  if (active === null) return planStart(input);
  const stay = (action: VoicePlanAction, backup: VoiceProviderId | null, paused: boolean): VoicePlan => ({
    action,
    activeProviderId: active,
    backupProviderId: backup,
    listenersPaused: paused,
  });
  const state = stateOf(input, active);
  if (!input.autoSwitch || state === "ok") return stay("stay", null, false);

  const skip = new Set([active, ...input.usedProviderIds]);
  const next = firstWithRoom(input, skip);
  if (state === "prepare") return stay(next === null ? "stay" : "prepare", next, false);
  if (next !== null) {
    return { action: "switch", activeProviderId: next, backupProviderId: active, listenersPaused: false };
  }
  return stay("stay", null, state === "exhausted");
}
