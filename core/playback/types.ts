/**
 * Types for the dual-deck playback machine.
 *
 * The host (the browser glue in `app/`) owns the real audio. It reports
 * timestamped observations as events, and the machine answers with commands
 * plus the next time it needs to be woken. The machine never reads a clock or
 * touches a media element.
 */
import { type MediaMs, type MonoMs, type UtcMs } from "../clock/time";
import { type TierCapabilities, type TierCrossfadeMode } from "../tiering/types";

/** Physical deck identifier. */
export type DeckId = "A" | "B";

/** Browser engine profile used by the drift servo guards. */
export type BrowserEngineProfile = "standard" | "webkit" | "firefox";

/** Why a deck could not load or play. Detail goes to logs, never to listeners. */
export type DeckErrorCode = "network" | "decode" | "unsupported" | "cors" | "unknown";

/** Why the transport is recovering or failed. */
export type FailureCode = DeckErrorCode | "stall" | "timeout";

/** Timeline entry as sent by the station control plane (plain JSON numbers). */
export interface ScheduledTimelineItem {
  readonly channelId: string;
  readonly itemId: string;
  readonly trackId: string;
  /** Cacheable CDN or object-storage URL. */
  readonly mediaUrl: string;
  /**
   * UTC ms at which this item's audio starts. When the previous item overlaps
   * it, this is also where the crossfade begins.
   */
  readonly startUtcMs: number;
  /** Playback length in ms from `startUtcMs`, including any overlap with the next item. */
  readonly durationMs: number;
  /** Media position (ms) the item starts from. */
  readonly cueInMs: number;
  /** Integrated loudness in LUFS from `Prepare`, or `null` if not analyzed. */
  readonly integratedLufs: number | null;
  /** True peak in dBTP from `Prepare`, or `null` if not analyzed. */
  readonly truePeakDb: number | null;
  /** Station ID or bumper: always a hard cut, hidden from play logs. */
  readonly isJingle: boolean;
  /**
   * Speed the item plays at from its start through the overlap with the previous
   * item (tempo matching, ADR 0001 decision 9). Absent means `1`. `durationMs`
   * stays the wall-clock time on air.
   */
  readonly tempoRatio?: number;
  /** How long the speed takes to ease back to `1` after the overlap. Absent means `0`. */
  readonly tempoReturnMs?: number;
  /**
   * How long the ratio is held from the start: the overlap with the previous item.
   * The server should send it, so a timeline that no longer lists the previous item
   * still gives every listener the same position. Absent: taken from the previous item.
   */
  readonly tempoHoldMs?: number;
}

/** A timeline item after validation at the edge of `core/`. */
export interface TimelineItem {
  readonly channelId: string;
  readonly itemId: string;
  readonly trackId: string;
  readonly mediaUrl: string;
  readonly startUtcMs: UtcMs;
  readonly endUtcMs: UtcMs;
  readonly durationMs: number;
  readonly cueInMs: MediaMs;
  readonly integratedLufs: number | null;
  readonly truePeakDb: number | null;
  readonly isJingle: boolean;
  /** `1` when the item is not tempo matched (or this device does not do it). */
  readonly tempoRatio: number;
  /** Wall-clock ms from `startUtcMs` the ratio is held: the overlap with the previous item. */
  readonly tempoHoldMs: number;
  /** Wall-clock ms the speed takes to ease back to `1` after the hold. */
  readonly tempoReturnMs: number;
}

/** What the machine asked a deck to load. The host echoes `generation` on every deck event. */
export interface DeckSlot {
  readonly generation: number;
  readonly item: TimelineItem;
  readonly loadedAtMono: MonoMs;
}

/** Last reported media position and when it was reported. */
export interface PositionObservation {
  readonly mediaMs: MediaMs;
  readonly atMono: MonoMs;
}

/**
 * One deck: the load the machine asked for, plus what the host last reported.
 * `commandedPlaying` and `rate` are the machine's own intent, not observations.
 * `rate` is the deck's own speed (1, or the drift servo's nudge); the item's
 * tempo plan comes on top of it and is not counted in it.
 */
export interface DeckState {
  readonly slot: DeckSlot | null;
  readonly ready: boolean;
  readonly position: PositionObservation | null;
  /** Last time the reported position changed (in any direction). */
  readonly lastAdvanceAtMono: MonoMs | null;
  /** When the position first moved since the deck was told to play; `null` before that. */
  readonly runningSinceMono: MonoMs | null;
  /** The last seek command, for the WebKit seek guard. */
  readonly lastSeekAtMono: MonoMs | null;
  readonly commandedPlaying: boolean;
  readonly rate: number;
}

/** Whether the listener wants sound, and whether something paused it for them. */
export interface PlaybackIntent {
  readonly wantsPlay: boolean;
  /** Paused by the idle guard. Cleared by `afk_resume`. */
  readonly afkPaused: boolean;
}

/** Browser audio permission state. */
export type AudioState = "locked" | "unlocking" | "ready" | "interrupted";

/** Where the sound comes from. */
export type PlaybackSource = "auto-dj" | "live";

/** What the machine is doing. Each kind carries only its own fields. */
export type Transport =
  | { readonly kind: "idle" }
  | { readonly kind: "loading"; readonly deck: DeckId }
  | { readonly kind: "playing"; readonly deck: DeckId }
  | {
      readonly kind: "fading";
      readonly from: DeckId;
      readonly to: DeckId;
      readonly startsAtUtcMs: UtcMs;
      readonly endsAtUtcMs: UtcMs;
    }
  | {
      readonly kind: "recovering";
      readonly retryAtMono: MonoMs;
      readonly code: FailureCode;
    }
  | { readonly kind: "failed"; readonly code: FailureCode };

/** Complete immutable state of the machine. */
export interface PlaybackState {
  readonly channelId: string;
  readonly engineProfile: BrowserEngineProfile;
  readonly intent: PlaybackIntent;
  readonly audio: AudioState;
  readonly source: PlaybackSource;
  readonly transport: Transport;
  readonly decks: Readonly<Record<DeckId, DeckState>>;
  readonly timeline: readonly TimelineItem[];
  /** Last server time reading, or `null` before the first one. */
  readonly clock: { readonly utc: UtcMs; readonly atMono: MonoMs } | null;
  readonly tier: TierCapabilities;
  readonly nextGeneration: number;
  /** Consecutive failed starts. Reset once a deck is seen advancing. */
  readonly retryStreak: number;
  /** Failed preloads of the upcoming item, so a broken file is not retried forever. */
  readonly preloadFailure: { readonly itemId: string; readonly count: number } | null;
  /** Latest random number from the host, used for retry jitter when no event brings one. */
  readonly randomUnit: number;
  /** When a coalesced timeline refresh may go out, or `null`. */
  readonly refreshDueMono: MonoMs | null;
  readonly lastRefreshMono: MonoMs | null;
  readonly lastClockResyncMono: MonoMs | null;
  readonly lastDriftCheckMono: MonoMs | null;
  /** Last time the machine ran. A large gap means the page was suspended. */
  readonly lastRunMono: MonoMs | null;
}

/** Listener-facing status derived from the state. Contains no internals. */
export type PlaybackStatus =
  | "idle"
  | "unlocking"
  | "buffering"
  | "playing"
  | "crossfading"
  | "recovering"
  | "paused_idle"
  | "live"
  | "failed";

/** Everything the host can tell the machine. Times are always monotonic. */
export type PlaybackEvent =
  | { readonly type: "user_play"; readonly now: MonoMs }
  | { readonly type: "user_pause"; readonly now: MonoMs }
  | { readonly type: "audio_unlocked"; readonly now: MonoMs }
  | { readonly type: "audio_interrupted"; readonly now: MonoMs }
  | { readonly type: "tier_changed"; readonly now: MonoMs; readonly tier: TierCapabilities }
  | {
      readonly type: "timeline_loaded";
      readonly now: MonoMs;
      readonly items: readonly TimelineItem[];
      readonly serverNowUtcMs: UtcMs;
    }
  | { readonly type: "clock_synced"; readonly now: MonoMs; readonly serverNowUtcMs: UtcMs }
  | {
      readonly type: "deck_ready";
      readonly now: MonoMs;
      readonly deck: DeckId;
      readonly generation: number;
      readonly durationMs: number;
    }
  | {
      readonly type: "deck_progress";
      readonly now: MonoMs;
      readonly deck: DeckId;
      readonly generation: number;
      readonly mediaMs: MediaMs;
    }
  /** The element stopped without being told to (phone call, headphones unplugged). */
  | { readonly type: "deck_paused"; readonly now: MonoMs; readonly deck: DeckId; readonly generation: number }
  | {
      readonly type: "deck_error";
      readonly now: MonoMs;
      readonly deck: DeckId;
      readonly generation: number;
      readonly code: DeckErrorCode;
      /** Random number in `[0, 1]` for backoff jitter. */
      readonly randomUnit: number;
    }
  | { readonly type: "live_start"; readonly now: MonoMs }
  | { readonly type: "live_end"; readonly now: MonoMs; readonly serverNowUtcMs: UtcMs }
  | { readonly type: "afk_pause"; readonly now: MonoMs }
  | { readonly type: "afk_resume"; readonly now: MonoMs }
  /** The tab became visible or the network came back. `randomUnit` spreads refreshes over time. */
  | { readonly type: "woke"; readonly now: MonoMs; readonly randomUnit: number }
  /** The host reached the deadline the machine asked for, or any other moment. Safe at any cadence. */
  | { readonly type: "wake"; readonly now: MonoMs; readonly randomUnit: number };

/** Why the machine asked for a new timeline. */
export type TimelineRefreshReason = "lookahead_low" | "empty_timeline" | "wake_resync" | "deck_failed";

/** Why the machine asked for a clock resync. */
export type ClockResyncReason = "wake" | "stale" | "suspend_gap";

/** Instructions for the host. The host executes them and reports back with events. */
export type PlaybackCommand =
  | { readonly type: "unlock_audio" }
  /** Playback gave up after its retries. For diagnostics only; nothing has to be done. */
  | { readonly type: "report_failure"; readonly code: FailureCode; readonly attempts: number }
  | {
      readonly type: "load_deck";
      readonly deck: DeckId;
      readonly generation: number;
      readonly item: TimelineItem;
      readonly startPositionMs: MediaMs;
      /** Loudness-leveling gain to hold on this deck. */
      readonly gain: number;
    }
  | {
      readonly type: "play_deck";
      readonly deck: DeckId;
      readonly generation: number;
      /** Position the deck should play from right now. The host seeks if it is elsewhere. */
      readonly positionMs: MediaMs;
    }
  | { readonly type: "pause_deck"; readonly deck: DeckId }
  | { readonly type: "release_deck"; readonly deck: DeckId }
  | { readonly type: "seek_deck"; readonly deck: DeckId; readonly generation: number; readonly positionMs: MediaMs }
  | { readonly type: "set_deck_rate"; readonly deck: DeckId; readonly rate: number }
  | {
      /**
       * Ease the deck's rate linearly from `fromRate` to `toRate`, starting at
       * `startsAtUtcMs` and lasting `durationMs`. The host runs it on its own
       * timers or the audio clock, so a throttled page cannot stall it. A start
       * in the past means the ramp is already under way.
       */
      readonly type: "ramp_deck_rate";
      readonly deck: DeckId;
      readonly generation: number;
      readonly fromRate: number;
      readonly toRate: number;
      readonly startsAtUtcMs: UtcMs;
      readonly durationMs: number;
    }
  | {
      /**
       * Start `toDeck` at `startsAtUtcMs` and fade over `fadeMs` (`0` is a hard cut).
       * The host puts this on the audio clock so a throttled page cannot delay it.
       */
      readonly type: "schedule_transition";
      readonly fromDeck: DeckId;
      readonly toDeck: DeckId;
      readonly toGeneration: number;
      readonly startsAtUtcMs: UtcMs;
      readonly fadeMs: number;
      readonly curve: TierCrossfadeMode;
      readonly fromGain: number;
      readonly toGain: number;
      readonly toStartPositionMs: MediaMs;
    }
  | { readonly type: "cancel_transition"; readonly toDeck: DeckId }
  | { readonly type: "request_timeline_refresh"; readonly channelId: string; readonly reason: TimelineRefreshReason }
  | { readonly type: "resync_clock"; readonly reason: ClockResyncReason };

/** Result of one machine step. */
export interface PlaybackTransition {
  readonly state: PlaybackState;
  readonly commands: readonly PlaybackCommand[];
  /**
   * When the machine next needs to run, or `null` when it needs nothing until
   * an event arrives. Running later is safe: decisions never depend on how
   * often the machine runs.
   */
  readonly nextWakeMono: MonoMs | null;
}
