/** Co-hosting: this DJ's microphone in a show another DJ runs. The show itself (music, pads, ending it) stays theirs. */
import type { OpenMic } from "./mic";

/** `mic`: the browser would not give the microphone. `gone`: taken out, or the show ended. While in, the voice keeps trying by itself. */
export type CohostProblem = "mic" | "gone" | "refused";
export type Cohost = { readonly phase: "out" | "joining" | "in"; readonly muted: boolean; readonly problem: CohostProblem | null };

export type CohostDeps = {
  readonly voice: { start(track: MediaStreamTrack): void; stop(): void; setMuted(muted: boolean): void; resumeAudio(): void; };
  readonly open: OpenMic;
  /** The microphone's processing: `on` gives the track to send, `setMuted` answers false when it did not take the change. */
  readonly mix: { prime(): void; on(mic: MediaStreamTrack): MediaStreamTrack; setMuted(muted: boolean): boolean; off(): void };
  /** Gives the place back to the show. */
  readonly leave: () => Promise<void>;
};

export function createCohost({ voice, open, mix, leave }: CohostDeps) {
  let state: Cohost = { phase: "out", muted: false, problem: null };
  let mic: MediaStreamTrack | null = null;
  const listeners = new Set<() => void>();
  const set = (next: Partial<Cohost>) => {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  };

  const end = (problem: CohostProblem | null): void => {
    if (state.phase === "out") return;
    voice.stop();
    mix.off();
    mic?.stop();
    mic = null;
    set({ phase: "out", muted: false, problem });
  };

  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Call from a press: the microphone and the sound of the others need one. */
    async join(): Promise<void> {
      if (state.phase !== "out") return;
      set({ phase: "joining", problem: null });
      mix.prime();
      const track = await open();
      if (track === null) return set({ phase: "out", problem: "mic" });
      mic = track;
      // A device pulled out, or permission taken away.
      track.addEventListener("ended", () => {
        if (mic !== track) return;
        end("mic");
        void leave();
      });
      set({ phase: "in" });
      voice.start(mix.on(track));
    },
    toggleMute(): void {
      if (state.phase !== "in") return;
      const muted = !state.muted;
      if (!mix.setMuted(muted)) voice.setMuted(muted);
      voice.resumeAudio();
      set({ muted });
    },
    /** Leaving on purpose. */
    leave(): void {
      if (state.phase !== "in") return;
      end(null);
      void leave();
    },
    /** The server says they are no longer in the show. */
    ended: (why: "gone" | "refused") => end(why),
  };
}
