/**
 * Pure domain types for dual-deck synchronized playback, browser engine
 * profiles, timeline items, state-machine events, and explicit effect commands.
 */

/** Physical playback deck identifier. */
export type DeckId = "A" | "B";

/** Active station source mode for the listener playback engine. */
export type PlaybackMode = "auto-dj" | "live";

/**
 * Browser engine profile controlling drift-servo guardrails (WebKit
 * premature-seek protection, Firefox coarse rate nudging, or standard).
 */
export type BrowserEngineProfile = "standard" | "webkit" | "firefox";

/** Deterministic lifecycle status of the dual-deck playback state machine. */
export type PlaybackStatus =
  | "idle"
  | "unlocking"
  | "buffering"
  | "playing"
  | "crossfading"
  | "stalled"
  | "reconnecting"
  | "afk_paused"
  | "live_override"
  | "error";

/** Authoritative timeline entry emitted by the station control plane. */
export interface ScheduledTimelineItem {
  /** Target station channel identifier. */
  readonly channelId: string;
  /** Unique timeline slot identifier. */
  readonly itemId: string;
  /** Canonical library track identifier. */
  readonly trackId: string;
  /** Cacheable CDN/object-storage media URL. */
  readonly mediaUrl: string;
  /** Scheduled UTC start epoch timestamp in integer ms. */
  readonly startUtcMs: number;
  /** Scheduled playback duration in integer ms. */
  readonly durationMs: number;
  /** Media source trim-in offset in integer ms. */
  readonly trimStartMs: number;
  /** Automix cue-in point relative to media start in integer ms. */
  readonly cueInMs: number;
  /** Automix cue-out point relative to media start in integer ms. */
  readonly cueOutMs: number;
  /** Pre-computed EBU R128 integrated loudness in LUFS, or `null` if unset. */
  readonly integratedLufs: number | null;
  /** Whether this item is a station ID/bumper excluded from public logs. */
  readonly isJingle: boolean;
}

/** Observed state of a single audio deck (`"A"` or `"B"`). */
export interface DeckSnapshot {
  /** Deck identifier. */
  readonly deckId: DeckId;
  /** Loaded timeline `itemId`, or `null` when empty. */
  readonly itemId: string | null;
  /** Loaded `trackId`, or `null` when empty. */
  readonly trackId: string | null;
  /** Loaded `mediaUrl`, or `null` when empty. */
  readonly mediaUrl: string | null;
  /** Monotonic timestamp (ms) when media load began, or `null`. */
  readonly loadedAtMonoMs: number | null;
  /** Monotonic timestamp (ms) of the latest seek command, or `null`. */
  readonly lastSeekAtMonoMs: number | null;
  /** Monotonic timestamp (ms) of the latest forward media progress, or `null`. */
  readonly lastProgressAtMonoMs: number | null;
  /** Latest reported media playback position in integer ms. */
  readonly mediaPositionMs: number;
  /** Reported media duration in integer ms (`0` before metadata loads). */
  readonly durationMs: number;
  /** Linear deck gain in `[0, 1]`. */
  readonly gain: number;
  /** Active playback rate multiplier (nominal `1.0`). */
  readonly playbackRate: number;
  /** Whether the media element/buffer has enough data to start playback. */
  readonly ready: boolean;
  /** Whether the deck is currently playing. */
  readonly playing: boolean;
}

/** Immutable state snapshot owned by the dual-deck playback state machine. */
export interface PlaybackState {
  /** Channel identifier scoped to this player instance. */
  readonly channelId: string;
  /** Active broadcast mode (`"auto-dj"` or `"live"`). */
  readonly mode: PlaybackMode;
  /** Current playback lifecycle status. */
  readonly status: PlaybackStatus;
  /** Browser engine profile used for drift/seek safety decisions. */
  readonly engineProfile: BrowserEngineProfile;
  /** Whether audio output has been unlocked by a user gesture. */
  readonly audioUnlocked: boolean;
  /** Whether the listener currently intends playback to be active. */
  readonly userWantsPlay: boolean;
  /** Deck currently serving (or buffering) the primary item. */
  readonly activeDeck: DeckId;
  /** Deck reserved for lookahead preloading and crossfade handoff. */
  readonly standbyDeck: DeckId;
  /** Per-deck state snapshots. */
  readonly decks: Readonly<Record<DeckId, DeckSnapshot>>;
  /** Sorted authoritative timeline items in integer UTC ms. */
  readonly timeline: readonly ScheduledTimelineItem[];
  /** Currently active timeline `itemId`, or `null`. */
  readonly currentItemId: string | null;
  /** Preloaded upcoming timeline `itemId` on `standbyDeck`, or `null`. */
  readonly preloadedItemId: string | null;
  /** Target `itemId` for an in-flight crossfade transition, or `null`. */
  readonly transitionTargetItemId: string | null;
  /** Monotonic timestamp (ms) when the current crossfade transition started, or `null`. */
  readonly transitionStartedAtMonoMs: number | null;
  /** Current consecutive reconnect attempt counter (`0` when healthy). */
  readonly reconnectAttempt: number;
  /** Monotonic timestamp (ms) when the next reconnect retry may fire, or `null`. */
  readonly nextReconnectMonoMs: number | null;
  /** Monotonic timestamp (ms) of the latest `tick` event, or `null`. */
  readonly lastTickMonoMs: number | null;
  /** Latest server UTC timestamp (ms) observed by the machine, or `null`. */
  readonly lastServerNowUtcMs: number | null;
  /** Monotonic timestamp (ms) when a stall was first detected, or `null`. */
  readonly stallStartedMonoMs: number | null;
  /** Monotonic timestamp (ms) of the last timeline refresh request, or `null`. */
  readonly lastRefreshRequestedMonoMs: number | null;
  /** Last fatal or recoverable error code, or `null`. */
  readonly errorCode: string | null;
}

/** Input events processed deterministically by the dual-deck state machine. */
export type PlaybackEvent =
  | { readonly type: "gesture_unlock"; readonly nowMonoMs: number }
  | { readonly type: "audio_unlocked"; readonly nowMonoMs: number }
  | { readonly type: "user_play"; readonly nowMonoMs: number }
  | { readonly type: "user_pause"; readonly nowMonoMs: number }
  | {
      readonly type: "load_timeline";
      readonly items: readonly ScheduledTimelineItem[];
      readonly serverNowUtcMs: number;
      readonly nowMonoMs: number;
    }
  | {
      readonly type: "deck_ready";
      readonly deckId: DeckId;
      readonly itemId: string;
      readonly durationMs: number;
      readonly nowMonoMs: number;
    }
  | {
      readonly type: "deck_progress";
      readonly deckId: DeckId;
      readonly itemId: string;
      readonly mediaPositionMs: number;
      readonly nowMonoMs: number;
    }
  | {
      readonly type: "deck_error";
      readonly deckId: DeckId;
      readonly itemId: string | null;
      readonly code: string;
      readonly nowMonoMs: number;
      readonly randomUnit: number;
    }
  | {
      readonly type: "transition_started";
      readonly fromDeck: DeckId;
      readonly toDeck: DeckId;
      readonly targetItemId: string;
      readonly nowMonoMs: number;
    }
  | {
      readonly type: "transition_completed";
      readonly activeDeck: DeckId;
      readonly itemId: string;
      readonly nowMonoMs: number;
    }
  | { readonly type: "enter_live_override"; readonly nowMonoMs: number }
  | {
      readonly type: "exit_live_override";
      readonly serverNowUtcMs: number;
      readonly nowMonoMs: number;
    }
  | { readonly type: "afk_pause"; readonly nowMonoMs: number }
  | { readonly type: "afk_resume"; readonly nowMonoMs: number }
  | {
      readonly type: "tick";
      readonly nowMonoMs: number;
      readonly serverNowUtcMs: number;
      readonly randomUnit: number;
    }
  | { readonly type: "visibility_visible"; readonly nowMonoMs: number }
  | { readonly type: "network_online"; readonly nowMonoMs: number };

/** Reason tags attached to timeline refresh commands. */
export type TimelineRefreshReason =
  | "lookahead_low"
  | "empty_timeline"
  | "wake_resync"
  | "live_exit";

/** Reason tags attached to clock resync commands. */
export type ClockResyncReason = "visibility_visible" | "network_online" | "stale";

/** Discriminated union of pure side-effect commands emitted by the reducer. */
export type PlaybackCommand =
  | { readonly type: "unlock_audio" }
  | {
      readonly type: "load_deck";
      readonly deckId: DeckId;
      readonly item: ScheduledTimelineItem;
      readonly startPositionMs: number;
    }
  | {
      readonly type: "play_deck";
      readonly deckId: DeckId;
      readonly itemId: string;
      readonly startPositionMs: number;
    }
  | { readonly type: "pause_deck"; readonly deckId: DeckId }
  | { readonly type: "seek_deck"; readonly deckId: DeckId; readonly positionMs: number }
  | { readonly type: "set_deck_gain"; readonly deckId: DeckId; readonly gain: number }
  | { readonly type: "set_deck_rate"; readonly deckId: DeckId; readonly rate: number }
  | {
      readonly type: "schedule_transition";
      readonly fromDeck: DeckId;
      readonly toDeck: DeckId;
      readonly targetItemId: string;
      readonly startsAtUtcMs: number;
      readonly durationMs: number;
    }
  | {
      readonly type: "request_timeline_refresh";
      readonly channelId: string;
      readonly reason: TimelineRefreshReason;
    }
  | {
      readonly type: "schedule_reconnect";
      readonly attempt: number;
      readonly delayMs: number;
      readonly runAtMonoMs: number;
    }
  | { readonly type: "cancel_reconnect" }
  | {
      readonly type: "emit_afk_prompt";
      readonly channelId: string;
      readonly idleForMs: number;
    }
  | { readonly type: "resync_clock"; readonly reason: ClockResyncReason };
