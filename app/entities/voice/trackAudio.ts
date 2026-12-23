import { followOutput } from "../output/output";

/**
 * Plays raw audio tracks through `<audio>` elements, for the providers whose library hands over tracks and leaves the
 * playing to the page. One element per track id; blocked autoplay is remembered so a later tap can start it.
 */
export interface TrackAudio {
  /** Plays a track. A second call for the same track id does nothing. */
  add(track: MediaStreamTrack): void;
  remove(trackId: string): void;
  ids(): readonly string[];
  tracks(): readonly MediaStreamTrack[];
  clear(): void;
  isBlocked(): boolean;
  resume(): Promise<void>;
  setVolume(volume: number): void;
}

export function createTrackAudio(
  /** `heard`: told of each track that is played; its answer is called when the track goes. */
  host: { append(element: HTMLMediaElement): void; heard?(track: MediaStreamTrack): () => void },
  makeElement: () => HTMLMediaElement = () => document.createElement("audio"),
): TrackAudio {
  const elements = new Map<string, HTMLMediaElement>();
  const held = new Map<string, MediaStreamTrack>();
  const gone = new Map<string, () => void>();
  let volume = 1;
  /** Tracks the browser refused to start. A track that leaves takes its entry with it. */
  const blocked = new Set<string>();
  const forget = new Map<HTMLMediaElement, () => void>();
  const drop = (element: HTMLMediaElement): void => {
    forget.get(element)?.();
    forget.delete(element);
    element.srcObject = null;
    element.remove();
  };
  return {
    add(track): void {
      if (elements.has(track.id)) return;
      const element = makeElement();
      element.autoplay = true;
      element.volume = volume;
      element.srcObject = new MediaStream([track]);
      elements.set(track.id, element);
      held.set(track.id, track);
      host.append(element);
      forget.set(element, followOutput(element));
      const stop = host.heard?.(track);
      if (stop !== undefined) gone.set(track.id, stop);
      // A browser may refuse to start audio before a tap.
      void Promise.resolve(element.play?.()).catch(() => {
        if (elements.get(track.id) === element) blocked.add(track.id);
      });
    },
    remove(trackId): void {
      const element = elements.get(trackId);
      if (element === undefined) return;
      drop(element);
      elements.delete(trackId);
      held.delete(trackId);
      blocked.delete(trackId);
      gone.get(trackId)?.();
      gone.delete(trackId);
    },
    ids: () => [...elements.keys()],
    tracks: () => [...held.values()],
    clear(): void {
      for (const element of elements.values()) drop(element);
      elements.clear();
      held.clear();
      for (const stop of gone.values()) stop();
      gone.clear();
      blocked.clear();
    },
    isBlocked: () => blocked.size > 0,
    async resume(): Promise<void> {
      await Promise.all(
        [...elements].map(([id, element]) =>
          Promise.resolve(element.play()).then(
            () => {
              blocked.delete(id);
            },
            () => undefined,
          ),
        ),
      );
    },
    setVolume(next): void {
      volume = Math.min(1, Math.max(0, next));
      for (const element of elements.values()) element.volume = volume;
    },
  };
}
