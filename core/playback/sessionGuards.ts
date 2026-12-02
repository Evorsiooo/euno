/**
 * Pure session guard state machines for:
 * 1. Optional AFK idle listening prompt ("Are you still listening?")
 * 2. Multi-tab single-owner `BroadcastChannel` leadership and smooth crossfade handoff
 */
export {
  createAfkGuardState,
  reduceAfkGuard,
  type AfkGuardConfig,
  type AfkGuardEffect,
  type AfkGuardEvent,
  type AfkGuardState,
  type AfkGuardTransition,
} from "./afkGuard";
export {
  createTabOwnershipState,
  reduceTabOwnership,
  type ResolvedTabOwnershipConfig,
  type TabChannelMessage,
  type TabOwnershipCommand,
  type TabOwnershipConfig,
  type TabOwnershipEvent,
  type TabOwnershipState,
  type TabOwnershipTransition,
  type TabRole,
} from "./tabOwnership";
