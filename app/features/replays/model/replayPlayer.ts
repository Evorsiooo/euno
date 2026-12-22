/**
 * The replay in the player: one at a time, kept outside the screens so it carries on from page to page and shows in
 * the Player bar. The show's own clock says what should be heard; the mixer follows it.
 */
import { useSyncExternalStore } from "react";
import { requestLimit } from "../../../entities/session/requestLimit";
import { currentStation } from "../../../entities/station/station";
import { DUCK_FALLBACK, duckSettingsFromAnswer, type DuckSettings } from "../../../entities/voice/duck";
import { createReplayMixer } from "./mixer";
import type { ReplayShow } from "./replayData";
import { field } from "../../../entities/session/json";
import { onDesk, PRELOAD_MS, soundsAt } from "./timeline";

/** How often the files are put in step with the show's clock, and the voice's level is looked at. */
const STEP_MS = 250;
const LISTEN_MS = 50;

export type ReplayState = { readonly show: ReplayShow | null; readonly playing: boolean; readonly positionMs: number; readonly failed: boolean };

export type ReplayDeps = {
  readonly makeContext: () => AudioContext | null;
  readonly makeMixer?: typeof createReplayMixer;
  readonly readDuck?: () => Promise<DuckSettings>;
  readonly now?: () => number;
};

// The station's own timings, read with the ducking rules. Until then, the server's starting values.
let preloadMs = PRELOAD_MS;
let driftMs = 350;

function takeTimings(body: unknown): void {
  const preload = field(body, "settings", "player", "replayPreloadMs");
  const drift = field(body, "settings", "player", "replayDriftMs");
  if (typeof preload === "number" && preload > 0) preloadMs = preload;
  if (typeof drift === "number" && drift > 0) driftMs = drift;
}

async function stationDuck(): Promise<DuckSettings> {
  const limit = requestLimit(undefined, currentStation().requestTimeoutSeconds);
  try {
    const response = await fetch("/api/station-settings", { credentials: "omit", signal: limit.signal });
    if (!response.ok) return DUCK_FALLBACK;
    const body: unknown = await response.json();
    takeTimings(body);
    return duckSettingsFromAnswer(body);
  } catch {
    return DUCK_FALLBACK;
  } finally {
    limit.done();
  }
}

export function createReplayPlayer({ makeContext, makeMixer = createReplayMixer, readDuck = stationDuck, now = () => performance.now() }: ReplayDeps) {
  let state: ReplayState = { show: null, playing: false, positionMs: 0, failed: false };
  const listeners = new Set<() => void>();
  let context: AudioContext | null = null;
  let mixer: ReturnType<typeof createReplayMixer> | null = null;
  let duck = DUCK_FALLBACK;
  let asked = false;
  let volume = 1;
  /** The share of the volume while another tab is taking over, 1 otherwise. */
  let fade = 1;
  let timers: ReturnType<typeof setInterval>[] = [];
  /** The show position the clock was last set from, and when. */
  let anchor = { positionMs: 0, atMs: 0 };

  const set = (next: Partial<ReplayState>) => {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  };
  const clock = () => (state.playing ? anchor.positionMs + (now() - anchor.atMs) : state.positionMs);

  const halt = () => {
    timers.forEach(clearInterval);
    timers = [];
    mixer?.pause();
  };

  const step = () => {
    const { show } = state;
    if (show === null || mixer === null) return;
    const positionMs = clock();
    if (positionMs >= show.durationMs) {
      halt();
      set({ playing: false, positionMs: show.durationMs });
      return;
    }
    mixer.keep(soundsAt(show, positionMs, preloadMs));
    if (show.desk !== undefined) mixer.keepDesk(onDesk(show, positionMs) ? show.desk : null, positionMs);
    set({ positionMs });
  };

  const pause = () => {
    const positionMs = clock();
    halt();
    set({ playing: false, positionMs });
  };

  /** Call from a press: browsers start sound only then. */
  const run = (positionMs: number) => {
    halt();
    context ??= makeContext();
    if (context === null) return set({ failed: true, playing: false });
    void context.resume().catch(() => undefined);
    if (!asked) {
      asked = true;
      void readDuck().then((read) => (duck = read));
    }
    mixer ??= makeMixer({ context, duck: () => duck, driftMs: () => driftMs, onFailed: () => set({ failed: true }), onPlaying: () => set({ failed: false }), onBlocked: pause });
    mixer.setVolume(volume * fade);
    anchor = { positionMs, atMs: now() };
    set({ playing: true, positionMs });
    timers = [setInterval(step, STEP_MS), setInterval(() => mixer?.listen(now()), LISTEN_MS)];
    step();
  };

  const forget = () => {
    halt();
    mixer?.close();
    mixer = null;
  };

  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Plays this show: from where it was left, or from the start when it is another one or had ended. */
    play(show: ReplayShow, fromMs?: number) {
      const same = state.show?.id === show.id;
      if (!same) forget();
      const left = same && state.positionMs < show.durationMs ? clock() : 0;
      const positionMs = Math.min(Math.max(0, fromMs ?? left), show.durationMs);
      set({ show, failed: false });
      run(positionMs);
    },
    pause,
    /** Moves within the show in the player; it keeps playing if it was. */
    seek(positionMs: number) {
      const { show, playing } = state;
      if (show === null) return;
      const to = Math.min(Math.max(0, positionMs), show.durationMs);
      if (playing) return run(to);
      set({ positionMs: to });
    },
    setVolume(level: number) {
      volume = level;
      mixer?.setVolume(level * fade);
    },
    setFade(share: number) {
      fade = share;
      mixer?.setVolume(volume * share);
    },
    /** Takes the replay out of the player. */
    close() {
      forget();
      set({ show: null, playing: false, positionMs: 0, failed: false });
    },
  };
}

export const replayPlayer = createReplayPlayer({ makeContext: () => (typeof AudioContext === "undefined" ? null : new AudioContext()) });

export function useReplayPlayer(): ReplayState {
  return useSyncExternalStore(replayPlayer.subscribe, replayPlayer.state, replayPlayer.state);
}

/** 0:25, 12:04, 1:02:03. */
export function lengthText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return hours === 0 ? `${minutes}:${two(total % 60)}` : `${hours}:${two(minutes)}:${two(total % 60)}`;
}
