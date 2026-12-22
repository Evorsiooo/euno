/**
 * Plays the files of a replay through one audio graph: the music through a level that gives way while the recorded
 * voice talks, the voice straight to the listener. Needs a press to start, as browsers require.
 */
import { createTalkDetectorState, evaluateTalkDetector, type TalkDetectorState } from "../../../../core";
import type { DuckSettings } from "../../../entities/voice/duck";
import type { Sound } from "./timeline";
import { createDeskMix, type DeskMix } from "../../../entities/desk/deskMix";
import { deskAt, type ReplayDesk } from "./deskReplay";

/** A file that has drifted further than this from where it should be is moved. */
const DRIFT_MS = 350;

type Held = { readonly element: HTMLAudioElement; readonly source: AudioNode; readonly kind: Sound["kind"] };

export type MixerDeps = {
  readonly context: AudioContext;
  readonly duck: () => DuckSettings;
  readonly makeAudio?: () => HTMLAudioElement;
  /** How far a file may be from its place before it jumps there, in ms. */
  readonly driftMs?: () => number;
  /** A file could not be played. */
  readonly onFailed: () => void;
  /** A song is sounding, so an earlier failure is over. */
  readonly onPlaying: () => void;
  /** The browser refused to start sound. */
  readonly onBlocked: () => void;
};

export function createReplayMixer({ context, duck, makeAudio = () => new Audio(), driftMs = () => DRIFT_MS, onFailed, onPlaying, onBlocked }: MixerDeps) {
  const master = context.createGain();
  const music = context.createGain();
  const talk = context.createAnalyser();
  music.connect(master);
  talk.connect(master);
  master.connect(context.destination);
  const samples = new Float32Array(talk.fftSize);
  const held = new Map<string, Held>();
  let decks: DeskMix | null = null;
  let detector: TalkDetectorState | null = null;
  let rules: DuckSettings | null = null;

  const open = (sound: Sound): Held => {
    const element = makeAudio();
    element.crossOrigin = "anonymous";
    element.preload = "auto";
    element.src = sound.url;
    element.addEventListener("error", onFailed);
    if (sound.kind === "music") element.addEventListener("playing", onPlaying);
    const source = context.createMediaElementSource(element);
    source.connect(sound.kind === "music" ? music : talk);
    const made = { element, source, kind: sound.kind };
    held.set(sound.key, made);
    return made;
  };

  const drop = (key: string): void => {
    const gone = held.get(key);
    if (gone === undefined) return;
    held.delete(key);
    gone.element.removeEventListener("error", onFailed);
    gone.element.removeEventListener("playing", onPlaying);
    gone.element.pause();
    gone.element.removeAttribute("src");
    gone.element.load();
    gone.source.disconnect();
  };

  const run = (element: HTMLAudioElement, offsetMs: number): void => {
    // Past the file's own end (its listed length is longer than its sound): leave it silent.
    if (Number.isFinite(element.duration) && offsetMs / 1_000 >= element.duration) return;
    if (Math.abs(element.currentTime * 1_000 - offsetMs) > driftMs()) element.currentTime = offsetMs / 1_000;
    if (element.paused) {
      void element.play().catch((error: unknown) => {
        if ((error as { name?: string }).name === "NotAllowedError") onBlocked();
      });
    }
  };

  return {
    /** Holds exactly these files, each where it should be. */
    keep(sounds: readonly Sound[]): void {
      const wanted = new Set(sounds.map((sound) => sound.key));
      for (const key of [...held.keys()]) if (!wanted.has(key)) drop(key);
      for (const sound of sounds) {
        const { element } = held.get(sound.key) ?? open(sound);
        if (sound.offsetMs >= 0) run(element, sound.offsetMs);
        else if (!element.paused) element.pause();
      }
    },
    /** Plays the desk's decks as they stood at `positionMs`, under the voice like the rest of the music. `null` stops them. */
    keepDesk(desk: ReplayDesk | null, positionMs: number): void {
      if (desk === null) return decks?.stop();
      decks ??= createDeskMix({ context, output: music, driftMs });
      decks.update(deskAt(desk, positionMs), desk.tracks, positionMs, 1);
    },
    /** Lowers the music while the voice talks. Call often. */
    listen(monoMs: number): void {
      const next = duck();
      if (rules !== next || detector === null) {
        rules = next;
        detector = createTalkDetectorState({ openThresholdDb: next.openDb, closeThresholdDb: Math.min(next.openDb, next.closeDb), attackMs: next.attackMs, holdMs: next.holdMs, releaseMs: next.releaseMs, duckGainLinear: next.musicPercent / 100 });
      }
      if (!next.enabled) {
        music.gain.value = 1;
        return;
      }
      talk.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      detector = evaluateTalkDetector(detector, 10 * Math.log10(sum / samples.length), Math.trunc(monoMs));
      music.gain.setTargetAtTime(detector.bedGainLinear, context.currentTime, 0.05);
    },
    setVolume(level: number): void {
      master.gain.value = level;
    },
    pause(): void {
      decks?.stop();
      for (const { element } of held.values()) element.pause();
    },
    close(): void {
      decks?.stop();
      for (const key of [...held.keys()]) drop(key);
      master.disconnect();
    },
  };
}
