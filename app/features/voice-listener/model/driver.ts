/**
 * What the listener client needs from one voice provider's browser library. A driver is loaded only when a join of its
 * `clientKind` arrives, so a station that never uses a provider never downloads it. Drivers hold no policy: when to join,
 * renew or leave is the client's job.
 */
export type ListenerJoin = {
  readonly providerId: string;
  readonly clientKind: string;
  readonly endpoint: string | null;
  readonly token: string;
  readonly expiresAtUtcMs: number;
  readonly roomRef: string;
};

export interface ListenerVoiceDriver {
  /** Connects and starts playing the room's audio. Rejects when it cannot. Calls `onClosed` once if the connection later ends by itself. */
  connect(join: ListenerJoin, onClosed: () => void): Promise<void>;
  /** Leaves. Safe to call twice and when never connected. */
  disconnect(): Promise<void>;
}

/** Finds the driver for a `clientKind`, or null when this browser has none for it. */
export type DriverLoader = (clientKind: string) => Promise<ListenerVoiceDriver | null>;
