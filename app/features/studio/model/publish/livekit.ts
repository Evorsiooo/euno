import type { VoiceJoin } from "../../../../entities/voice/join";
import type { Publisher } from "./types";

/**
 * The pieces of `livekit-client` used to send the DJ's microphone: `new Room()`, `room.connect(url, token,
 * { autoSubscribe: false })`, `room.localParticipant.publishTrack(mediaStreamTrack, { source })` and
 * `RoomEvent.Disconnected` (read in the 2.26.3 type definitions). Not yet run against a real LiveKit project.
 */
export interface LiveKitRoomLike {
  on(event: string, handler: () => void): unknown;
  connect(url: string, token: string, options: Record<string, unknown>): Promise<unknown>;
  disconnect(): Promise<unknown> | void;
  readonly localParticipant: { publishTrack(track: MediaStreamTrack, options: Record<string, unknown>): Promise<unknown> };
}
export interface LiveKitModuleLike {
  Room: new () => LiveKitRoomLike;
  RoomEvent: { Disconnected: string };
  Track: { Source: { Microphone: string } };
}

export function createLiveKitPublisher(lib: LiveKitModuleLike): Publisher {
  let room: LiveKitRoomLike | null = null;
  const disconnect = async (): Promise<void> => {
    const current = room;
    room = null;
    await Promise.resolve(current?.disconnect()).catch(() => undefined);
  };
  return {
    async connect(join: VoiceJoin, mic, onClosed): Promise<void> {
      if (join.endpoint === null) throw new Error("no endpoint");
      const next = new lib.Room();
      room = next;
      next.on(lib.RoomEvent.Disconnected, () => {
        if (room === next) onClosed();
      });
      try {
        await next.connect(join.endpoint, join.token, { autoSubscribe: false });
        await next.localParticipant.publishTrack(mic, { source: lib.Track.Source.Microphone });
      } catch (error) {
        await disconnect();
        throw error;
      }
    },
    disconnect,
  };
}

export async function loadLiveKitPublisher(): Promise<Publisher> {
  return createLiveKitPublisher(await import("livekit-client"));
}
