import type { ListenerJoin, ListenerVoiceDriver } from "../driver";
import { createTrackAudio } from "../../../../entities/voice/trackAudio";

/**
 * The pieces of `@daily-co/daily-js` this driver uses. Written from Daily's reference (VERIFIED by reading, 2026-12-17):
 * `createCallObject()`, `join({ url, token, startAudioOff, startVideoOff })`, the `track-started`, `track-stopped`,
 * `left-meeting` and `error` events, `leave()` and `destroy()`. The room's address is the join's `roomRef` (the adapter
 * keeps the room's own URL there, see multi-host.md section 4). Nothing here has run against a real Daily account
 * (UNKNOWN until the real-account run), including what a token reaching its end does.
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
type TrackEvent = { readonly track: MediaStreamTrack };

export function createDailyDriver(
  lib: DailyModuleLike,
  host: { append(element: HTMLMediaElement): void },
  makeElement?: () => HTMLMediaElement,
): ListenerVoiceDriver {
  let call: DailyCallLike | null = null;
  let wanted = false;
  const audio = createTrackAudio(host, makeElement);
  const close = async (target: DailyCallLike): Promise<void> => {
    await target.leave().catch(() => undefined);
    await Promise.resolve(target.destroy()).catch(() => undefined);
  };
  return {
    async connect(join: ListenerJoin, onClosed: () => void): Promise<void> {
      const previous = call;
      call = null;
      audio.clear();
      if (previous !== null) await close(previous);
      const next = lib.createCallObject({ subscribeToTracksAutomatically: true, audioSource: false, videoSource: false });
      next.on("track-started", ((event: TrackEvent) => {
        if (event.track.kind === "audio") audio.add(event.track);
      }));
      next.on("track-stopped", ((event: TrackEvent) => audio.remove(event.track.id)));
      let ended = false;
      const closed = (): void => {
        // Before the join is done the failure is reported by rejecting, below.
        ended = true;
        if (wanted && call === next) onClosed();
      };
      next.on("left-meeting", closed);
      next.on("error", closed);
      wanted = true;
      try {
        await next.join({ url: join.roomRef, token: join.token, startAudioOff: true, startVideoOff: true });
        // The call can end while the join is still running: that is a failed join, not a live one.
        if (ended) throw new Error("ended");
      } catch (error) {
        wanted = false;
        await Promise.resolve(next.destroy()).catch(() => undefined);
        throw error;
      }
      call = next;
    },
    isAudioBlocked: () => audio.isBlocked(),
    voiceTracks: () => audio.tracks(),
    resumeAudio: () => audio.resume(),
    setVolume: (next: number) => audio.setVolume(next),
    async disconnect(): Promise<void> {
      wanted = false;
      const current = call;
      call = null;
      audio.clear();
      if (current !== null) await close(current);
    },
  };
}

/** Loads `@daily-co/daily-js` only when a Daily join arrives. */
export async function loadDailyDriver(): Promise<ListenerVoiceDriver> {
  const mod = (await import("@daily-co/daily-js")) as unknown as { default: DailyModuleLike };
  return createDailyDriver(mod.default, { append: (element) => document.body.appendChild(element) });
}
