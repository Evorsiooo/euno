import { roomVoices } from "../../../../entities/voice/roomVoices";
import type { VoiceJoin } from "../../../../entities/voice/join";

/** Where the elements that play the others in the room are put. */
export type AudioHost = { append(element: HTMLMediaElement): void; heard?(track: MediaStreamTrack): () => void };

export const pageAudio: AudioHost = { append: (element) => void document.body.appendChild(element), heard: (track) => roomVoices.add(track) };

/** One connection to one provider's room, sending this DJ's microphone and playing the other DJs in it. When to connect or leave is the voice client's job. */
export interface Publisher {
  /** Connects and sends `mic`. Rejects when it cannot. Calls `onClosed` once if the connection later ends by itself. */
  connect(join: VoiceJoin, mic: MediaStreamTrack, onClosed: () => void): Promise<void>;
  /** Leaves. Safe to call twice. It does not stop the microphone, which other rooms may be using. */
  disconnect(): Promise<void>;
  /** Starts the others' voices if the browser blocked them; call from a press. */
  resumeAudio?(): Promise<void>;
}

/** Finds the publisher for a `clientKind`, or null when this browser has none for it. */
export type PublisherLoader = (clientKind: string) => Promise<Publisher | null>;
