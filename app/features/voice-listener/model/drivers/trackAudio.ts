/**
 * Plays raw audio tracks through `<audio>` elements, for the providers whose library hands over tracks and leaves the
 * playing to the page. One element per track id; blocked autoplay is remembered so a later tap can start it.
 */
export interface TrackAudio {
  /** Plays a track. A second call for the same track id does nothing. */
  add(track: MediaStreamTrack): void;
  remove(trackId: string): void;
  ids(): readonly string[];
  clear(): void;
  isBlocked(): boolean;
  resume(): Promise<void>;
  setVolume(volume: number): void;
}

export function createTrackAudio(
  host: { append(element: HTMLMediaElement): void },
  makeElement: () => HTMLMediaElement = () => document.createElement("audio"),
): TrackAudio {
  const elements = new Map<string, HTMLMediaElement>();
  let volume = 1;
  let blocked = false;
  const drop = (element: HTMLMediaElement): void => {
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
      host.append(element);
      // A browser may refuse to start audio before a tap.
      void Promise.resolve(element.play?.()).catch(() => {
        blocked = true;
      });
    },
    remove(trackId): void {
      const element = elements.get(trackId);
      if (element === undefined) return;
      drop(element);
      elements.delete(trackId);
    },
    ids: () => [...elements.keys()],
    clear(): void {
      for (const element of elements.values()) drop(element);
      elements.clear();
      blocked = false;
    },
    isBlocked: () => blocked,
    async resume(): Promise<void> {
      await Promise.all(
        [...elements.values()].map((element) =>
          Promise.resolve(element.play()).then(
            () => {
              blocked = false;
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
