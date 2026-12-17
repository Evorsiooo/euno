import type { ListenerJoin, ListenerVoiceDriver } from "../driver";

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
  makeElement: () => HTMLMediaElement = () => document.createElement("audio"),
): ListenerVoiceDriver {
  let call: DailyCallLike | null = null;
  let wanted = false;
  const elements = new Map<string, HTMLMediaElement>();
  const cleanUp = (): void => {
    for (const element of elements.values()) {
      element.srcObject = null;
      element.remove();
    }
    elements.clear();
  };
  return {
    async connect(join: ListenerJoin, onClosed: () => void): Promise<void> {
      const next = lib.createCallObject({ subscribeToTracksAutomatically: true, audioSource: false, videoSource: false });
      next.on("track-started", ((event: TrackEvent) => {
        if (event.track.kind !== "audio") return;
        const element = makeElement();
        element.autoplay = true;
        element.srcObject = new MediaStream([event.track]);
        elements.get(event.track.id)?.remove();
        elements.set(event.track.id, element);
        host.append(element);
      }));
      next.on("track-stopped", ((event: TrackEvent) => {
        const element = elements.get(event.track.id);
        element?.remove();
        elements.delete(event.track.id);
      }));
      const closed = (): void => {
        if (wanted) onClosed();
      };
      next.on("left-meeting", closed);
      next.on("error", closed);
      wanted = true;
      try {
        await next.join({ url: join.roomRef, token: join.token, startAudioOff: true, startVideoOff: true });
      } catch (error) {
        wanted = false;
        await Promise.resolve(next.destroy()).catch(() => undefined);
        throw error;
      }
      call = next;
    },
    async disconnect(): Promise<void> {
      wanted = false;
      const current = call;
      call = null;
      cleanUp();
      if (current === null) return;
      await current.leave().catch(() => undefined);
      await Promise.resolve(current.destroy()).catch(() => undefined);
    },
  };
}

/** Loads `@daily-co/daily-js` only when a Daily join arrives. */
export async function loadDailyDriver(): Promise<ListenerVoiceDriver> {
  const mod = (await import("@daily-co/daily-js")) as unknown as { default: DailyModuleLike };
  return createDailyDriver(mod.default, { append: (element) => document.body.appendChild(element) });
}
