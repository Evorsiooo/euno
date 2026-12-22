/**
 * Tempo (BPM) estimate from decoded audio: the level in 5 ms frames, its rises, and the autocorrelation of those rises. The strongest
 * repeat time inside the allowed BPM range wins; a mild preference for the 120 BPM region settles ties, and a repeat at half the lag
 * wins when it is nearly as strong (a 140 BPM beat also repeats at 70). A track whose level hardly moves has no tempo. Pure.
 */
import type { DecodedPcm } from "./options";

const ENVELOPE_RATE = 200;
/** How strong (share of the best repeat) the repeat at half the lag must be to be taken as the beat. */
const HALF_LAG_SHARE = 0.5;
/** Frames either side used for the slow average that is removed from the rises (0.2 s). */
const SLOW_HALF_WIDTH = 20;

export interface TempoEstimate {
  readonly bpm: number | null;
  readonly confidence: number;
  /** Where a beat falls, in ms from the start of the track (the first one at or after 0); null without a tempo. */
  readonly beatOffsetMs: number | null;
}

export interface TempoLimits {
  readonly minBpm: number;
  readonly maxBpm: number;
  readonly analysisSeconds: number;
  readonly minConfidence: number;
  /** Smallest level movement (see `levelCurve`) that counts as a beat at all; below it there is no tempo. */
  readonly minContrast: number;
}

/** Level (RMS, mixed to mono) in 5 ms frames from the middle of the track, and how much it moves compared with its average. */
function levelCurve(pcm: DecodedPcm, analysisSeconds: number): { readonly env: Float64Array; readonly contrast: number; readonly fromSample: number; readonly frame: number } {
  const first = pcm.channels[0];
  if (first === undefined) return { env: new Float64Array(0), contrast: 0, fromSample: 0, frame: 1 };
  const frame = Math.max(1, Math.round(pcm.sampleRate / ENVELOPE_RATE));
  const wanted = Math.min(first.length, Math.round(analysisSeconds * pcm.sampleRate));
  const from = Math.floor((first.length - wanted) / 2);
  const frames = Math.floor(wanted / frame);
  const env = new Float64Array(frames);
  const count = pcm.channels.length;
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let i = 0; i < frame; i += 1) {
      let mixed = 0;
      for (const ch of pcm.channels) mixed += (ch[from + f * frame + i] ?? 0) / count;
      sum += mixed * mixed;
    }
    env[f] = Math.sqrt(sum / frame);
  }
  let mean = 0;
  for (const v of env) mean += v / Math.max(1, frames);
  let variance = 0;
  for (const v of env) variance += (v - mean) ** 2 / Math.max(1, frames);
  return { env, contrast: mean > 0 ? Math.sqrt(variance) / mean : 0, fromSample: from, frame };
}

/** The rises of the level, with the slow average removed so a steady loud part does not look like a beat. */
function onsetCurve(env: Float64Array): Float64Array {
  const frames = env.length;
  const onset = new Float64Array(frames);
  for (let f = 1; f < frames; f += 1) onset[f] = Math.max(0, (env[f] ?? 0) - (env[f - 1] ?? 0));
  const flat = new Float64Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, f - SLOW_HALF_WIDTH); k <= Math.min(frames - 1, f + SLOW_HALF_WIDTH); k += 1) {
      sum += onset[k] ?? 0;
      n += 1;
    }
    flat[f] = Math.max(0, (onset[f] ?? 0) - sum / n);
  }
  return flat;
}

function autocorrelation(curve: Float64Array, lag: number): number {
  let sum = 0;
  for (let i = lag; i < curve.length; i += 1) sum += (curve[i] ?? 0) * (curve[i - lag] ?? 0);
  return sum / Math.max(1, curve.length - lag);
}

function foldIntoRange(bpm: number, min: number, max: number): number | null {
  let value = bpm;
  for (let i = 0; i < 4 && value < min; i += 1) value *= 2;
  for (let i = 0; i < 4 && value > max; i += 1) value /= 2;
  return value >= min && value <= max ? value : null;
}

/** The lag whose repeat scores best, weighted towards the 120 BPM region. Only peaks count. 0 when there is none. */
function bestLagOf(scores: Float64Array, minLag: number, maxLag: number): number {
  let bestLag = 0;
  let bestWeighted = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    const here = scores[lag] ?? 0;
    if (here < (scores[lag - 1] ?? 0) || here < (scores[lag + 1] ?? 0)) continue;
    const bpm = (60 * ENVELOPE_RATE) / lag;
    const weighted = here * Math.exp(-0.5 * Math.log2(bpm / 120) ** 2);
    if (weighted > bestWeighted) {
      bestWeighted = weighted;
      bestLag = lag;
    }
  }
  return bestLag;
}

/** The strongest peak within two frames of `lag`, or 0 when there is none. */
function peakNear(scores: Float64Array, lag: number): number {
  let best = 0;
  for (let l = lag - 2; l <= lag + 2; l += 1) {
    const here = scores[l] ?? 0;
    if (here >= (scores[l - 1] ?? 0) && here >= (scores[l + 1] ?? 0) && here > (scores[best] ?? 0)) best = l;
  }
  return best;
}

/** A strong repeat at half the best lag is the real beat when it is nearly as strong: take it. */
function preferShorterBeat(scores: Float64Array, lag: number, minLag: number): number {
  const half = Math.round(lag / 2);
  if (half < minLag) return lag;
  const candidate = peakNear(scores, half);
  return candidate !== 0 && (scores[candidate] ?? 0) >= HALF_LAG_SHARE * (scores[lag] ?? 0) ? candidate : lag;
}

/** Lag in frames with the peak position refined between frames (parabola through the three scores around it). */
function refinedLag(scores: Float64Array, lag: number): number {
  const a = scores[lag - 1] ?? 0;
  const c = scores[lag + 1] ?? 0;
  const denom = a - 2 * (scores[lag] ?? 0) + c;
  return lag + (denom === 0 ? 0 : Math.max(-1, Math.min(1, (0.5 * (a - c)) / denom)));
}

/** The frame within one beat at which the rises line up best, with beats `lag` frames apart. */
function beatPhase(curve: Float64Array, lag: number): number {
  let best = 0;
  let bestSum = -1;
  for (let start = 0; start < lag; start += 1) {
    let sum = 0;
    for (let beat = 0; Math.round(start + beat * lag) < curve.length; beat += 1) sum += curve[Math.round(start + beat * lag)] ?? 0;
    if (sum > bestSum) {
      bestSum = sum;
      best = start;
    }
  }
  return best;
}

export function estimateTempo(pcm: DecodedPcm, limits: TempoLimits): TempoEstimate {
  const none: TempoEstimate = { bpm: null, confidence: 0, beatOffsetMs: null };
  if (!(limits.minBpm > 0) || limits.maxBpm < limits.minBpm) return none;
  const { env, contrast, fromSample, frame } = levelCurve(pcm, limits.analysisSeconds);
  const curve = onsetCurve(env);
  const zero = autocorrelation(curve, 0);
  if (curve.length < ENVELOPE_RATE * 4 || zero <= 0 || contrast < limits.minContrast) return none;
  // search a wider band than the allowed range, then fold into it
  const minLag = Math.max(2, Math.floor((60 * ENVELOPE_RATE) / (limits.maxBpm * 2)));
  const maxLag = Math.min(curve.length >> 1, Math.ceil((60 * ENVELOPE_RATE) / (limits.minBpm / 2)));
  const scores = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag += 1) scores[lag] = autocorrelation(curve, lag);
  const first = bestLagOf(scores, minLag, maxLag);
  if (first === 0) return none;
  const lag = preferShorterBeat(scores, first, minLag);
  const exact = refinedLag(scores, lag);
  const bpm = foldIntoRange((60 * ENVELOPE_RATE) / exact, limits.minBpm, limits.maxBpm);
  const confidence = Math.max(0, Math.min(1, (scores[lag] ?? 0) / zero));
  if (bpm === null || confidence < limits.minConfidence) return { bpm: null, confidence, beatOffsetMs: null };
  // Counted back from the analysed part to the start of the track.
  const beatMs = ((fromSample + beatPhase(curve, exact) * frame) / pcm.sampleRate) * 1_000;
  return { bpm: Math.round(bpm * 10) / 10, confidence, beatOffsetMs: Math.round(beatMs % (60_000 / bpm)) };
}
