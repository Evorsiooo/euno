import { followOutput } from "../../../../entities/output/output";
import type { ListenerJoin, ListenerVoiceDriver } from "../driver";

/**
 * The pieces of `livekit-client` this driver uses. Written from the SDK's own README and reference (VERIFIED by reading,
 * livekit-client 2.26.3, 2026-12-17): `new Room()`, `room.connect(url, token)`, `RoomEvent.TrackSubscribed` giving a track
 * whose `attach()` returns a media element, `RoomEvent.Disconnected`, and `room.disconnect()`. Nothing here has run
 * against a real LiveKit project (UNKNOWN until the real-account run).
 */
export interface LiveKitRoomLike {
  on(event: string, handler: (...args: never[]) => void): unknown;
  connect(url: string, token: string): Promise<unknown>;
  disconnect(): Promise<unknown> | void;
  /** False while the browser blocks audio; `startAudio()` must then be called from a tap (README, VERIFIED). */
  readonly canPlaybackAudio: boolean;
  startAudio(): Promise<void>;
}
export interface LiveKitTrackLike {
  readonly mediaStreamTrack?: MediaStreamTrack;
  readonly kind: string;
  attach(): HTMLMediaElement;
  detach(): unknown;
}
export interface LiveKitModuleLike {
  Room: new () => LiveKitRoomLike;
  RoomEvent: { TrackSubscribed: string; TrackUnsubscribed: string; Disconnected: string; AudioPlaybackStatusChanged: string };
  Track: { Kind: { Audio: string } };
}

/** Builds the driver from the loaded library, so tests pass a fake one. Audio only: a listener never publishes. */
export function createLiveKitDriver(lib: LiveKitModuleLike, host: { append(element: HTMLMediaElement): void }): ListenerVoiceDriver {
  let room: LiveKitRoomLike | null = null;
  let wanted = false;
  let volume = 1;
  const attached = new Map<LiveKitTrackLike, HTMLMediaElement>();
  const forget = new Map<HTMLMediaElement, () => void>();
  const drop = (element: HTMLMediaElement): void => {
    forget.get(element)?.();
    forget.delete(element);
    element.remove();
  };
  const cleanUp = (): void => {
    for (const element of attached.values()) drop(element);
    attached.clear();
  };
  return {
    async connect(join: ListenerJoin, onClosed: () => void): Promise<void> {
      if (join.endpoint === null) throw new Error("no endpoint");
      // A second connect replaces the first: the old room is closed quietly.
      const previous = room;
      room = null;
      cleanUp();
      if (previous !== null) await Promise.resolve(previous.disconnect()).catch(() => undefined);
      const next = new lib.Room();
      next.on(lib.RoomEvent.TrackSubscribed, (track: LiveKitTrackLike) => {
        if (track.kind !== lib.Track.Kind.Audio) return;
        const element = track.attach();
        element.volume = volume;
        attached.set(track, element);
        host.append(element);
        forget.set(element, followOutput(element));
      });
      next.on(lib.RoomEvent.TrackUnsubscribed, (track: LiveKitTrackLike) => {
        if (track.kind !== lib.Track.Kind.Audio) return;
        track.detach();
        const element = attached.get(track);
        if (element !== undefined) drop(element);
        attached.delete(track);
      });
      next.on(lib.RoomEvent.Disconnected, () => {
        if (wanted && room === next) onClosed();
      });
      wanted = true;
      try {
        await next.connect(join.endpoint, join.token);
      } catch (error) {
        wanted = false;
        // A half-open attempt must not keep running.
        await Promise.resolve(next.disconnect()).catch(() => undefined);
        throw error;
      }
      room = next;
    },
    voiceTracks: () => [...attached.keys()].flatMap((track) => (track.mediaStreamTrack === undefined ? [] : [track.mediaStreamTrack])),
    isAudioBlocked: () => room !== null && !room.canPlaybackAudio,
    async resumeAudio(): Promise<void> {
      if (room !== null && !room.canPlaybackAudio) await room.startAudio().catch(() => undefined);
    },
    setVolume(next: number): void {
      volume = Math.min(1, Math.max(0, next));
      for (const element of attached.values()) element.volume = volume;
    },
    async disconnect(): Promise<void> {
      wanted = false;
      const current = room;
      room = null;
      cleanUp();
      await current?.disconnect();
    },
  };
}

/** Loads `livekit-client` only when a LiveKit join arrives, so stations that never use it never download it. */
export async function loadLiveKitDriver(): Promise<ListenerVoiceDriver> {
  const lib = (await import("livekit-client")) as unknown as LiveKitModuleLike;
  return createLiveKitDriver(lib, { append: (element) => document.body.appendChild(element) });
}
