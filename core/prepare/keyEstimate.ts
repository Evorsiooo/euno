/**
 * Musical key from decoded audio, as a Camelot code (ADR 0001: harmonic mixing). The strength of each of the twelve pitch
 * classes is measured over the middle of the track and compared with the Krumhansl-Kessler major and minor key profiles.
 * An estimate: a track that fits no key well has none. Pure.
 */
import type { DecodedPcm } from "./options";

/** The analysis runs on audio brought down to about this rate; the notes measured stay below 1 kHz. */
const TARGET_RATE = 11_025;
const FRAME = 4_096;
/** MIDI notes C2 to B5. */
const LOW_NOTE = 36;
const HIGH_NOTE = 83;

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export interface KeyLimits {
  readonly analysisSeconds: number;
  /** Lowest correlation (0 to 1) with a key profile at which a key is reported. */
  readonly minCorrelation: number;
}

/** The middle of the track, mixed to mono and averaged down to a low rate. */
function monoSlice(pcm: DecodedPcm, seconds: number): { readonly samples: Float64Array; readonly rate: number } {
  const step = Math.max(1, Math.round(pcm.sampleRate / TARGET_RATE));
  const length = pcm.channels[0]?.length ?? 0;
  const wanted = Math.min(length, Math.round(seconds * pcm.sampleRate));
  const from = Math.floor((length - wanted) / 2);
  const samples = new Float64Array(Math.floor(wanted / step));
  const count = step * pcm.channels.length;
  for (let i = 0; i < samples.length; i += 1) {
    let sum = 0;
    for (const channel of pcm.channels) for (let k = 0; k < step; k += 1) sum += channel[from + i * step + k] ?? 0;
    samples[i] = sum / count;
  }
  return { samples, rate: pcm.sampleRate / step };
}

/** Power at one frequency in one windowed frame (Goertzel). */
function powerAt(frame: Float64Array, omega: number): number {
  const coefficient = 2 * Math.cos(omega);
  let first = 0;
  let second = 0;
  for (const sample of frame) {
    const next = sample + coefficient * first - second;
    second = first;
    first = next;
  }
  return first * first + second * second - coefficient * first * second;
}

function chroma(samples: Float64Array, rate: number): Float64Array {
  const sum = new Float64Array(12);
  const frame = new Float64Array(FRAME);
  const window = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
  for (let at = 0; at + FRAME <= samples.length; at += FRAME) {
    for (let i = 0; i < FRAME; i += 1) frame[i] = (samples[at + i] ?? 0) * (window[i] ?? 0);
    for (let note = LOW_NOTE; note <= HIGH_NOTE; note += 1) {
      const omega = (2 * Math.PI * 440 * 2 ** ((note - 69) / 12)) / rate;
      sum[note % 12] = (sum[note % 12] ?? 0) + Math.sqrt(Math.max(0, powerAt(frame, omega)));
    }
  }
  return sum;
}

function correlation(a: ArrayLike<number>, b: readonly number[], shift: number): number {
  const mean = (values: ArrayLike<number>) => Array.from(values).reduce((total, value) => total + value, 0) / values.length;
  const meanA = mean(a);
  const meanB = mean(b);
  let top = 0;
  let left = 0;
  let right = 0;
  for (let i = 0; i < 12; i += 1) {
    const x = (a[(i + shift) % 12] ?? 0) - meanA;
    const y = (b[i] ?? 0) - meanB;
    top += x * y;
    left += x * x;
    right += y * y;
  }
  return left > 0 && right > 0 ? top / Math.sqrt(left * right) : 0;
}

/** The Camelot code of a key: B is major, A is its relative minor. C major is 8B and A minor 8A. */
export function camelotOf(tonic: number, minor: boolean): string {
  const major = minor ? (tonic + 3) % 12 : tonic;
  return `${((major * 7 + 7) % 12) + 1}${minor ? "A" : "B"}`;
}

export function estimateKey(pcm: DecodedPcm, limits: KeyLimits): string | null {
  const { samples, rate } = monoSlice(pcm, limits.analysisSeconds);
  const found = chroma(samples, rate);
  let best = { score: -1, tonic: 0, minor: false };
  for (let tonic = 0; tonic < 12; tonic += 1) {
    for (const minor of [false, true]) {
      const score = correlation(found, minor ? MINOR : MAJOR, tonic);
      if (score > best.score) best = { score, tonic, minor };
    }
  }
  return best.score >= limits.minCorrelation && best.score > 0 ? camelotOf(best.tonic, best.minor) : null;
}
