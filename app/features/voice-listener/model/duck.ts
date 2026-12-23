/**
 * Lowers the music under the live voice. The level of what actually arrives is measured in the listener's browser,
 * so the music moves with the words and jingle pads, whatever delay the voice has. Where the browser will not measure,
 * the music stays as it is.
 */
import { createTalkDetectorState, evaluateTalkDetector, type TalkDetectorState } from "../../../../core";
import type { DuckSettings } from "../../../entities/voice/duck";
import { screenTimings } from "../../../entities/station/timings";

export type VoiceDuckerDeps = {
  readonly tracks: () => readonly MediaStreamTrack[];
  readonly settings: () => DuckSettings;
  /** The gain to give the music: 1 is untouched. */
  readonly onGain: (gain: number) => void;
  /** The audio context a press has already started (the player's): a browser may never start one made here. */
  readonly context: () => AudioContext | null;
  readonly now?: () => number;
};

type Meter = { readonly analyser: AnalyserNode; readonly source: AudioNode; readonly samples: Float32Array<ArrayBuffer> };

const levelDb = ({ analyser, samples }: Meter): number => {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return 10 * Math.log10(sum / samples.length);
};

function detector(rules: DuckSettings): TalkDetectorState {
  return createTalkDetectorState({
    openThresholdDb: rules.openDb,
    closeThresholdDb: Math.min(rules.openDb, rules.closeDb),
    attackMs: rules.attackMs,
    holdMs: rules.holdMs,
    releaseMs: rules.releaseMs,
    duckGainLinear: rules.musicPercent / 100,
  });
}

/** Starts watching. Returns the way to stop, which gives the music back. */
export function startVoiceDucker(deps: VoiceDuckerDeps): () => void {
  const { tracks, settings, onGain, context, now = () => performance.now() } = deps;
  const meters = new Map<MediaStreamTrack, Meter>();
  let state: TalkDetectorState | null = null;
  let rules: DuckSettings | null = null;
  let given = 1;

  const give = (gain: number): void => {
    if (gain === given) return;
    given = gain;
    onGain(gain);
  };

  const meterOf = (audio: AudioContext, track: MediaStreamTrack): Meter => {
    const held = meters.get(track);
    if (held !== undefined) return held;
    const source = audio.createMediaStreamSource(new MediaStream([track]));
    const analyser = audio.createAnalyser();
    source.connect(analyser);
    const meter = { analyser, source, samples: new Float32Array(analyser.fftSize) };
    meters.set(track, meter);
    return meter;
  };

  /** The loudest voice right now, or null when there is nothing to measure. */
  const listen = (): number | null => {
    const live = tracks();
    for (const [track, meter] of meters) {
      if (live.includes(track)) continue;
      meter.source.disconnect();
      meters.delete(track);
    }
    if (live.length === 0) return null;
    const audio = context();
    if (audio === null) return null;
    if (audio.state !== "running") {
      void audio.resume().catch(() => undefined);
      return null;
    }
    return Math.max(...live.map((track) => levelDb(meterOf(audio, track))));
  };

  const look = (): void => {
    if (rules !== settings()) {
      rules = settings();
      state = detector(rules);
    }
    try {
      const level = rules.enabled ? listen() : null;
      if (level === null) {
        state = detector(rules);
        give(1);
        return;
      }
      state = evaluateTalkDetector(state ?? detector(rules), level, Math.trunc(now()));
      give(state.bedGainLinear);
    } catch {
      give(1);
    }
  };

  const timer = setInterval(look, screenTimings().duckLookMs);
  return () => {
    clearInterval(timer);
    give(1);
    for (const meter of meters.values()) meter.source.disconnect();
    meters.clear();
  };
}
