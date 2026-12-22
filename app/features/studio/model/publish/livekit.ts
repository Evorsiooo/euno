import type { VoiceJoin } from "../../../../entities/voice/join";
import { createTrackAudio } from "../../../../entities/voice/trackAudio";
import { pageAudio, type AudioHost, type Publisher } from "./types";

/**
 * The pieces of `livekit-client` used to send the DJ's microphone: `new Room()`, `room.connect(url, token)`
 * (which subscribes to the others), `RoomEvent.TrackSubscribed` and `TrackUnsubscribed`, `room.localParticipant.publishTrack(mediaStreamTrack, { source })` and
 * `RoomEvent.Disconnected` (read in the 2.26.3 type definitions). Not yet run against a real LiveKit project.
 */
export interface LiveKitRoomLike {
  on(event: string, handler: (...args: never[]) => void): unknown;
  connect(url: string, token: string): Promise<unknown>;
  disconnect(): Promise<unknown> | void;
  readonly localParticipant: { publishTrack(track: MediaStreamTrack, options: Record<string, unknown>): Promise<unknown> };
}
export interface LiveKitModuleLike {
  Room: new () => LiveKitRoomLike;
  RoomEvent: { Disconnected: string; TrackSubscribed: string; TrackUnsubscribed: string };
  Track: { Source: { Microphone: string } };
}

type RemoteTrack = { readonly mediaStreamTrack?: MediaStreamTrack; readonly kind: string };

export function createLiveKitPublisher(lib: LiveKitModuleLike, host: AudioHost = pageAudio, makeElement?: () => HTMLMediaElement): Publisher {
  let room: LiveKitRoomLike | null = null;
  const audio = createTrackAudio(host, makeElement);
  const disconnect = async (): Promise<void> => {
    const current = room;
    room = null;
    audio.clear();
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
      next.on(lib.RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (room === next && track.kind === "audio" && track.mediaStreamTrack !== undefined) audio.add(track.mediaStreamTrack);
      });
      next.on(lib.RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        if (track.mediaStreamTrack !== undefined) audio.remove(track.mediaStreamTrack.id);
      });
      try {
        await next.connect(join.endpoint, join.token);
        await next.localParticipant.publishTrack(mic, { source: lib.Track.Source.Microphone });
      } catch (error) {
        await disconnect();
        throw error;
      }
    },
    disconnect,
    resumeAudio: () => audio.resume(),
  };
}

export async function loadLiveKitPublisher(): Promise<Publisher> {
  return createLiveKitPublisher(await import("livekit-client"));
}
