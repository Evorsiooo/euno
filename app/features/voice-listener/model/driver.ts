import type { VoiceJoin } from "../../../entities/voice/join";

/**
 * What the listener client needs from one voice provider's browser library. A driver is loaded only when a join of its
 * `clientKind` arrives, so a station that never uses a provider never downloads it. Drivers hold no policy: when to join,
 * renew or leave is the client's job.
 */
export type ListenerJoin = VoiceJoin;

export interface ListenerVoiceDriver {
  /** Connects and starts playing the room's audio. Rejects when it cannot. Calls `onClosed` once if the connection later ends by itself. */
  connect(join: ListenerJoin, onClosed: () => void): Promise<void>;
  /**
   * Starts audio the browser blocked. A browser may refuse to play a voice that arrives after the page's last tap; call this
   * from the next tap (the Play press). Safe to call at any time. Optional: a driver whose library needs no tap leaves it out.
   */
  resumeAudio?(): Promise<void>;
  /** Whether the browser is blocking the voice right now (the screen can then ask for a tap). */
  isAudioBlocked?(): boolean;
  /** The listener's volume, `0` to `1`, for the voice. */
  setVolume?(volume: number): void;
  /** The voice tracks being played now, for lowering the music under them. */
  voiceTracks?(): readonly MediaStreamTrack[];
  /** Leaves. Safe to call twice and when never connected. */
  disconnect(): Promise<void>;
}

/** Finds the driver for a `clientKind`, or null when this browser has none for it. */
export type DriverLoader = (clientKind: string) => Promise<ListenerVoiceDriver | null>;
