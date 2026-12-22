/** The other people this browser is hearing in a voice room, for whatever keeps them: the host's replay recording. */
type Watcher = (track: MediaStreamTrack) => () => void;

export function createRoomVoices() {
  const heard = new Map<MediaStreamTrack, (() => void)[]>();
  const watchers: Watcher[] = [];
  return {
    /** A voice is being played. Call the answer when it stops. */
    add(track: MediaStreamTrack): () => void {
      heard.set(track, watchers.map((watch) => watch(track)));
      return () => {
        heard.get(track)?.forEach((stop) => stop());
        heard.delete(track);
      };
    },
    /** `watch` is told of every voice, those already playing too, and answers how to let it go. */
    watch(watch: Watcher): void {
      watchers.push(watch);
      for (const [track, stops] of heard) stops.push(watch(track));
    },
  };
}

export const roomVoices = createRoomVoices();
