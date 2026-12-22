import type { VoiceJoin } from "../../../../entities/voice/join";
import { createTrackAudio } from "../../../../entities/voice/trackAudio";
import { pageAudio, type AudioHost, type Publisher } from "./types";

/**
 * The pieces of `@daily-co/daily-js` used to send the DJ's microphone: `createCallObject({ allowMultipleCallInstances })`,
 * `join({ url, token, audioSource: track, videoSource: false })`, `left-meeting`, `error`, `leave()` and `destroy()`
 * (read in the 0.96 type definitions). The DJ's browser may also be playing the public player, hence more than one call
 * object. The others are heard through `track-started` and `track-stopped`, leaving out this browser's own track
 * (`participant.local`). Not yet run against a real Daily account.
 */
export interface DailyCallLike {
  on(event: string, handler: (event: never) => void): unknown;
  join(options: Record<string, unknown>): Promise<unknown>;
  leave(): Promise<unknown>;
  destroy(): Promise<unknown> | void;
}
export interface DailyModuleLike {
  createCallObject(options: Record<string, unknown>): DailyCallLike;
}

type TrackEvent = { readonly track: MediaStreamTrack; readonly participant?: { readonly local?: boolean } | null };

export function createDailyPublisher(lib: DailyModuleLike, host: AudioHost = pageAudio, makeElement?: () => HTMLMediaElement): Publisher {
  let call: DailyCallLike | null = null;
  const audio = createTrackAudio(host, makeElement);
  const disconnect = async (): Promise<void> => {
    const current = call;
    call = null;
    audio.clear();
    if (current === null) return;
    await current.leave().catch(() => undefined);
    await Promise.resolve(current.destroy()).catch(() => undefined);
  };
  return {
    async connect(join: VoiceJoin, mic, onClosed): Promise<void> {
      const next = lib.createCallObject({ allowMultipleCallInstances: true, subscribeToTracksAutomatically: true, videoSource: false });
      call = next;
      const closed = (): void => {
        if (call === next) onClosed();
      };
      next.on("left-meeting", closed);
      next.on("error", closed);
      next.on("track-started", ((event: TrackEvent) => {
        if (call === next && event.track.kind === "audio" && event.participant?.local !== true) audio.add(event.track);
      }));
      next.on("track-stopped", ((event: TrackEvent) => audio.remove(event.track.id)));
      try {
        await next.join({ url: join.roomRef, token: join.token, audioSource: mic, videoSource: false, startAudioOff: false });
      } catch (error) {
        await disconnect();
        throw error;
      }
    },
    disconnect,
    resumeAudio: () => audio.resume(),
  };
}

export async function loadDailyPublisher(): Promise<Publisher> {
  const mod = (await import("@daily-co/daily-js")) as unknown as { default: DailyModuleLike };
  return createDailyPublisher(mod.default);
}
