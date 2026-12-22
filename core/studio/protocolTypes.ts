/**
 * Channel-scoped, versioned Live Studio command protocol types and constants.
 */

import type { StudioSnapshot } from "./snapshot";

/** Current wire protocol version for Live Studio commands. */
export const STUDIO_PROTOCOL_VERSION = 1 as const;

/** Longest accepted id string (channel, session, actor, track, pad, host). */
export const STUDIO_MAX_ID_LENGTH = 128;

/** Longest accepted free text (broadcast title, marker label, skip reason). */
export const STUDIO_MAX_TEXT_LENGTH = 200;

/**
 * Default maximum retained commands in the live sync buffer. This buffer
 * only lets a late listener catch up on recent commands; it is not the
 * replay record. Replay capture is persisted separately (Phase 4).
 */
export const DEFAULT_STUDIO_LOG_MAX_ENTRIES = 256;

/**
 * Default furthest into the future (ms) a command may ask to be applied. A
 * starting value, not validated against real networks; stations change it in
 * the `studioProtocol` settings.
 */
export const DEFAULT_STUDIO_MAX_APPLY_AHEAD_MS = 5_000;

export type StudioDeckId = "A" | "B";
export type StudioBroadcastMode = "voice_over_autodj" | "dj_desk";
export type StudioCrossfadeCurve = "equal_power" | "linear" | "cut";

/** Common channel-scoped, versioned envelope shared by all studio commands. */
export interface StudioCommandEnvelope {
  readonly version: typeof STUDIO_PROTOCOL_VERSION;
  readonly channelId: string;
  readonly sessionId: string;
  /** Strictly increasing positive sequence number (`>= 1`). */
  readonly seq: number;
  /** UTC timestamp in exact integer milliseconds. */
  readonly sentAtUtcMs: number;
  readonly actorId: string;
  /**
   * Optional UTC time (ms) at which every listener applies the command, so
   * all of them act together. Not before `sentAtUtcMs`, and not further ahead
   * than the `maxApplyAheadMs` limit. Without it the command applies at `sentAtUtcMs`.
   */
  readonly applyAtUtcMs?: number;
}

export interface BroadcastStartCommand extends StudioCommandEnvelope {
  readonly type: "broadcast.start";
  readonly payload: { readonly mode: StudioBroadcastMode; readonly title?: string };
}

export interface BroadcastEndCommand extends StudioCommandEnvelope {
  readonly type: "broadcast.end";
  readonly payload: { readonly reason: "host_ended" | "admin_takeover" | "lease_expired" };
}

export interface DeckLoadCommand extends StudioCommandEnvelope {
  readonly type: "deck.load";
  readonly payload: { readonly deckId: StudioDeckId; readonly trackId: string; readonly cueInMs?: number };
}

export interface DeckPlayCommand extends StudioCommandEnvelope {
  readonly type: "deck.play";
  readonly payload: { readonly deckId: StudioDeckId; readonly positionMs?: number };
}

export interface DeckPauseCommand extends StudioCommandEnvelope {
  readonly type: "deck.pause";
  readonly payload: { readonly deckId: StudioDeckId; readonly positionMs: number };
}

export interface DeckSeekCommand extends StudioCommandEnvelope {
  readonly type: "deck.seek";
  readonly payload: { readonly deckId: StudioDeckId; readonly positionMs: number };
}

export interface DeckCueCommand extends StudioCommandEnvelope {
  readonly type: "deck.cue";
  readonly payload: { readonly deckId: StudioDeckId; readonly cueMs: number };
}

export interface DeckGainCommand extends StudioCommandEnvelope {
  readonly type: "deck.gain";
  readonly payload: { readonly deckId: StudioDeckId; readonly gainDb: number };
}

export interface DeckEqCommand extends StudioCommandEnvelope {
  readonly type: "deck.eq";
  readonly payload: { readonly deckId: StudioDeckId; readonly lowDb: number; readonly midDb: number; readonly highDb: number };
}

export interface DeckPflCommand extends StudioCommandEnvelope {
  readonly type: "deck.pfl";
  readonly payload: { readonly deckId: StudioDeckId; readonly enabled: boolean };
}

export interface CrossfaderSetCommand extends StudioCommandEnvelope {
  readonly type: "crossfader.set";
  readonly payload: { readonly position: number; readonly curve: StudioCrossfadeCurve };
}

export interface SoundboardTriggerCommand extends StudioCommandEnvelope {
  readonly type: "soundboard.trigger";
  readonly payload: {
    readonly padId: string;
    readonly clipTrackId: string;
    readonly gainDb?: number;
    /** The jingle is also in the DJ's live voice, so a listener connected to it has heard it. */
    readonly onVoice?: boolean;
    /** Where a listener can get the file. Added by the server to what it hands out; never taken from a sender. */
    readonly url?: string;
  };
}

export interface MicMuteCommand extends StudioCommandEnvelope {
  readonly type: "mic.mute";
  readonly payload: { readonly hostId: string; readonly muted: boolean };
}

export interface AutodjDuckCommand extends StudioCommandEnvelope {
  readonly type: "autodj.duck";
  readonly payload: { readonly ducked: boolean; readonly targetGainLinear: number };
}

export interface AutodjQueueCommand extends StudioCommandEnvelope {
  readonly type: "autodj.queue";
  readonly payload: { readonly trackId: string; readonly position: "next" | "end" };
}

export interface AutodjSkipCommand extends StudioCommandEnvelope {
  readonly type: "autodj.skip";
  readonly payload: { readonly reason?: string };
}

export interface AutodjMoveCommand extends StudioCommandEnvelope {
  readonly type: "autodj.move";
  /** One step up or down, to the top, or (dragged) into the place of another upcoming item. */
  readonly payload: { readonly itemId: string; readonly direction: "up" | "down" | "top" } | { readonly itemId: string; readonly ontoItemId: string };
}

export interface AutodjRemoveCommand extends StudioCommandEnvelope {
  readonly type: "autodj.remove";
  readonly payload: { readonly itemId: string };
}

/** Stops the Auto-DJ music for listeners; the live voice goes on. */
export interface AutodjPauseCommand extends StudioCommandEnvelope {
  readonly type: "autodj.pause";
  readonly payload: Record<string, never>;
}

export interface AutodjResumeCommand extends StudioCommandEnvelope {
  readonly type: "autodj.resume";
  readonly payload: Record<string, never>;
}

export interface ReplayMarkerCommand extends StudioCommandEnvelope {
  readonly type: "replay.marker";
  readonly payload: { readonly label: string; readonly offsetMs: number; readonly kind: "chapter" | "highlight" | "track_change" };
}

/** Exhaustive discriminated union of all Live Studio control commands. */
export type StudioCommand =
  | BroadcastStartCommand
  | BroadcastEndCommand
  | DeckLoadCommand
  | DeckPlayCommand
  | DeckPauseCommand
  | DeckSeekCommand
  | DeckCueCommand
  | DeckGainCommand
  | DeckEqCommand
  | DeckPflCommand
  | CrossfaderSetCommand
  | SoundboardTriggerCommand
  | MicMuteCommand
  | AutodjDuckCommand
  | AutodjQueueCommand
  | AutodjSkipCommand
  | AutodjMoveCommand
  | AutodjRemoveCommand
  | AutodjPauseCommand
  | AutodjResumeCommand
  | ReplayMarkerCommand;

export type StudioCommandType = StudioCommand["type"];

/** Result returned by `parseStudioCommand`. */
export type ParseStudioCommandResult =
  | { readonly ok: true; readonly command: StudioCommand }
  | { readonly ok: false; readonly error: string };

/** Bounded monotonic command log state for live sync and show replay capture. */
export interface StudioCommandLogState {
  /** Studio state after `lastSeq`. Kept current on every append, so it survives eviction of old entries. */
  readonly snapshot: StudioSnapshot;
  readonly channelId: string;
  readonly sessionId: string;
  readonly lastSeq: number;
  readonly maxEntries: number;
  readonly entries: readonly StudioCommand[];
}

export type AppendStudioCommandError =
  | "channel_mismatch"
  | "session_mismatch"
  | "non_monotonic_seq"
  | "non_contiguous_seq";

export type AppendStudioCommandResult =
  | { readonly ok: true; readonly state: StudioCommandLogState }
  | { readonly ok: false; readonly reason: AppendStudioCommandError };
