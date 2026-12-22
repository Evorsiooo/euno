import type { DeadAirWatch } from "./deadAir";
import { openInput, readMicChoice } from "./micChoice";
import type { createDjVoice } from "./voice";
import type { StudioSession } from "./session";

/** `refused`: the browser would not give the microphone (permission, or none plugged in). `silenced`: muted as dead air. */
export type MicState = "none" | "asking" | "live" | "muted" | "silenced" | "refused";

export type OpenMic = () => Promise<MediaStreamTrack | null>;

/** The input and processing chosen in Audio check. */
export const openMic: OpenMic = async () => {
  try {
    const stream = await openInput(readMicChoice());
    return stream.getAudioTracks()[0] ?? null;
  } catch {
    return null;
  }
};

/**
 * Ties the microphone and the voice to the show: the microphone is asked for before going live, the voice starts once the
 * show has, and both stop when the show ends, however it ends. After a reload the microphone is asked for again.
 */
export type ShowWatch = Pick<StudioSession, "state"> & { subscribe(listener: () => void): () => void };

export function createMicControl(
  show: ShowWatch,
  voice: Pick<ReturnType<typeof createDjVoice>, "start" | "stop" | "setMuted">,
  open: OpenMic,
  watch: DeadAirWatch,
) {
  let state: MicState = "none";
  let track: MediaStreamTrack | null = null;
  let unwatch: (() => void) | null = null;
  /** While the microphone is being asked for, or a show is starting with it. */
  let busy = false;
  const listeners = new Set<() => void>();
  const set = (next: MicState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const release = () => {
    unwatch?.();
    unwatch = null;
    voice.stop();
    track?.stop();
    track = null;
  };
  const attach = (next: MediaStreamTrack) => {
    track = next;
    // A device pulled out, or permission taken away, during the show.
    next.addEventListener("ended", () => {
      if (track !== next) return;
      release();
      set("none");
    });
    voice.start(next);
    set("live");
    unwatch = watch(next, () => {
      if (state !== "live") return;
      voice.setMuted(true);
      set("silenced");
    });
  };
  /** Gets the microphone for a show that is already live. */
  const turnOn = async (): Promise<void> => {
    if (busy || track !== null) return;
    busy = true;
    set("asking");
    const next = await open();
    busy = false;
    if (show.state().phase !== "live") {
      next?.stop();
      set("none");
    } else if (next === null) set("refused");
    else attach(next);
  };
  show.subscribe(() => {
    const { phase } = show.state();
    if (phase === "off" && track !== null) {
      release();
      set("none");
    } else if (phase === "live" && state === "none") void turnOn();
  });

  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    turnOn,
    /** The open microphone, for the level bars; null when there is none. */
    track: () => track,
    /** Runs `start` (going live or taking over) only with a microphone in hand. */
    async goLive(start: () => Promise<void>): Promise<void> {
      if (busy) return;
      busy = true;
      set("asking");
      const next = await open();
      if (next === null) {
        busy = false;
        set("refused");
        return;
      }
      await start();
      busy = false;
      if (show.state().phase === "live") attach(next);
      else {
        next.stop();
        set("none");
      }
    },
    toggleMute(): void {
      if (state !== "live" && state !== "muted" && state !== "silenced") return;
      const muted = state === "live";
      voice.setMuted(muted);
      set(muted ? "muted" : "live");
    },
  };
}
