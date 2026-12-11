/**
 * Pure session guard state machines for:
 * 1. Optional AFK idle listening prompt ("Are you still listening?")
 * 2. Multi-tab single owner (Web Locks) with a smooth fade handoff
 */
export {
  createAfkGuardState,
  reduceAfkGuard,
  type AfkGuardConfig,
  type AfkGuardEffect,
  type AfkGuardEvent,
  type AfkListenerIntent,
  type AfkGuardState,
  type AfkGuardTransition,
} from "./afkGuard";
export {
  createTabOwnershipState,
  DEFAULT_TAB_HANDOFF_FADE_MS,
  mayPlay,
  reduceTabOwnership,
  type TabChannelMessage,
  type TabOwnershipCommand,
  type TabOwnershipConfig,
  type TabOwnershipEvent,
  type TabOwnershipState,
  type TabOwnershipTransition,
  type TabRole,
} from "./tabOwnership";
export {
  TabOwnershipDriver,
  type ChannelLike,
  type LockManagerLike,
  type TabOwnershipDriverOptions,
} from "./tabOwnershipDriver";
