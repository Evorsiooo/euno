/** The loudness of a microphone right now, in dB under full scale: the average (`rms`) and the loudest sample (`peak`). */
export type Level = { readonly rmsDb: number; readonly peakDb: number };
/** `read` gives null while the browser has not started measuring, which is unknown, not silence. */
export type LevelReader = { read(): Level | null; close(): void };

const FLOOR_DB = -90;
const toDb = (amplitude: number) => (amplitude > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(amplitude)) : FLOOR_DB);

export function levelOf(samples: Float32Array): Level {
  let sum = 0;
  let peak = 0;
  for (const sample of samples) {
    sum += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  return { rmsDb: toDb(Math.sqrt(sum / Math.max(1, samples.length))), peakDb: toDb(peak) };
}

export function readLevel(track: MediaStreamTrack): LevelReader {
  let context: AudioContext;
  let analyser: AnalyserNode;
  try {
    context = new AudioContext();
    analyser = context.createAnalyser();
    context.createMediaStreamSource(new MediaStream([track])).connect(analyser);
  } catch {
    return { read: () => null, close: () => {} };
  }
  const samples = new Float32Array(analyser.fftSize);
  return {
    read() {
      if (context.state !== "running") {
        void context.resume().catch(() => undefined);
        return null;
      }
      analyser.getFloatTimeDomainData(samples);
      return levelOf(samples);
    },
    close: () => void context.close().catch(() => undefined),
  };
}

/** How long a meter holds still when the person asks for less motion: the eye gets a reading, not a flicker. */
const STILL_MS = 1_000;

/** Of the readings taken every `readMs`, which is worth drawing: every one, or one a second with reduced motion. */
export function drawEvery(readMs: number): number {
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  return still ? Math.ceil(STILL_MS / readMs) : 1;
}
