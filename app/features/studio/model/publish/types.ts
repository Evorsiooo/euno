import type { VoiceJoin } from "../../../../entities/voice/join";

/** One connection to one provider's room, sending the DJ's microphone. When to connect or leave is the voice client's job. */
export interface Publisher {
  /** Connects and sends `mic`. Rejects when it cannot. Calls `onClosed` once if the connection later ends by itself. */
  connect(join: VoiceJoin, mic: MediaStreamTrack, onClosed: () => void): Promise<void>;
  /** Leaves. Safe to call twice. It does not stop the microphone, which other rooms may be using. */
  disconnect(): Promise<void>;
}

/** Finds the publisher for a `clientKind`, or null when this browser has none for it. */
export type PublisherLoader = (clientKind: string) => Promise<Publisher | null>;
