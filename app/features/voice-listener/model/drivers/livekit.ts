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
}
export interface LiveKitTrackLike {
  readonly kind: string;
  attach(): HTMLMediaElement;
  detach(): unknown;
}
export interface LiveKitModuleLike {
  Room: new () => LiveKitRoomLike;
  RoomEvent: { TrackSubscribed: string; TrackUnsubscribed: string; Disconnected: string };
  Track: { Kind: { Audio: string } };
}

/** Builds the driver from the loaded library, so tests pass a fake one. Audio only: a listener never publishes. */
export function createLiveKitDriver(lib: LiveKitModuleLike, host: { append(element: HTMLMediaElement): void }): ListenerVoiceDriver {
  let room: LiveKitRoomLike | null = null;
  let wanted = false;
  const attached = new Set<HTMLMediaElement>();
  const cleanUp = (): void => {
    for (const element of attached) element.remove();
    attached.clear();
  };
  return {
    async connect(join: ListenerJoin, onClosed: () => void): Promise<void> {
      if (join.endpoint === null) throw new Error("no endpoint");
      const next = new lib.Room();
      next.on(lib.RoomEvent.TrackSubscribed, ((track: LiveKitTrackLike) => {
        if (track.kind !== lib.Track.Kind.Audio) return;
        const element = track.attach();
        attached.add(element);
        host.append(element);
      }));
      next.on(lib.RoomEvent.TrackUnsubscribed, ((track: LiveKitTrackLike) => {
        if (track.kind === lib.Track.Kind.Audio) track.detach();
      }));
      wanted = true;
      next.on(lib.RoomEvent.Disconnected, (() => {
        if (wanted) onClosed();
      }));
      try {
        await next.connect(join.endpoint, join.token);
      } catch (error) {
        wanted = false;
        throw error;
      }
      room = next;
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
