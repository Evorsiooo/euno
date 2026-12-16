/**
 * Tempo (BPM) estimate from decoded audio: an onset curve (rises in energy of the sharpened signal, 200 per second)
 * and its autocorrelation. The strongest repeat time inside the allowed BPM range wins; a mild preference for the
 * 120 BPM region settles half/double-tempo ties. Pure; no platform globals.
 */
import type { DecodedPcm } from "./options";

const ENVELOPE_RATE = 200;

export interface TempoEstimate {
  readonly bpm: number | null;
  readonly confidence: number;
}

export interface TempoLimits {
  readonly minBpm: number;
  readonly maxBpm: number;
  readonly analysisSeconds: number;
  readonly minConfidence: number;
}

/** Energy of the first-difference signal in 5 ms frames, mixed to mono, taken from the middle of the track. */
function onsetCurve(pcm: DecodedPcm, analysisSeconds: number): Float64Array {
  const first = pcm.channels[0];
  if (first === undefined) return new Float64Array(0);
  const frame = Math.max(1, Math.round(pcm.sampleRate / ENVELOPE_RATE));
  const wanted = Math.min(first.length, Math.round(analysisSeconds * pcm.sampleRate));
  const from = Math.floor((first.length - wanted) / 2);
  const frames = Math.floor(wanted / frame);
  const env = new Float64Array(frames);
  const count = pcm.channels.length;
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let i = 0; i < frame; i += 1) {
      const at = from + f * frame + i;
      let d = 0;
      for (const ch of pcm.channels) d += ((ch[at] ?? 0) - (ch[at - 1] ?? 0)) / count;
      sum += d * d;
    }
    env[f] = Math.sqrt(sum / frame);
  }
  const onset = new Float64Array(frames);
  for (let f = 1; f < frames; f += 1) onset[f] = Math.max(0, (env[f] ?? 0) - (env[f - 1] ?? 0));
  // remove the slow average so a steady loud part does not look like a beat
  const half = 20;
  const flat = new Float64Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let s = 0, n = 0;
    for (let k = Math.max(0, f - half); k <= Math.min(frames - 1, f + half); k += 1) { s += onset[k] ?? 0; n += 1; }
    flat[f] = Math.max(0, (onset[f] ?? 0) - s / n);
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

export function estimateTempo(pcm: DecodedPcm, limits: TempoLimits): TempoEstimate {
  const none: TempoEstimate = { bpm: null, confidence: 0 };
  if (!(limits.minBpm > 0) || limits.maxBpm < limits.minBpm) return none;
  const curve = onsetCurve(pcm, limits.analysisSeconds);
  const zero = autocorrelation(curve, 0);
  if (curve.length < ENVELOPE_RATE * 4 || zero <= 0) return none;
  // search a wider band than the allowed range, then fold into it
  const lowBpm = limits.minBpm / 2;
  const highBpm = limits.maxBpm * 2;
  const minLag = Math.max(2, Math.floor((60 * ENVELOPE_RATE) / highBpm));
  const maxLag = Math.min(curve.length >> 1, Math.ceil((60 * ENVELOPE_RATE) / lowBpm));
  const scores = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag += 1) scores[lag] = autocorrelation(curve, lag);
  let bestLag = 0;
  let bestWeighted = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    const here = scores[lag] ?? 0;
    if (here < (scores[lag - 1] ?? 0) || here < (scores[lag + 1] ?? 0)) continue; // peaks only
    const bpm = (60 * ENVELOPE_RATE) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 1.0) ** 2);
    if (here * prior > bestWeighted) { bestWeighted = here * prior; bestLag = lag; }
  }
  if (bestLag === 0) return none;
  const a = scores[bestLag - 1] ?? 0, b = scores[bestLag] ?? 0, c = scores[bestLag + 1] ?? 0;
  const denom = a - 2 * b + c;
  const shift = denom === 0 ? 0 : Math.max(-1, Math.min(1, (0.5 * (a - c)) / denom));
  const bpm = foldIntoRange((60 * ENVELOPE_RATE) / (bestLag + shift), limits.minBpm, limits.maxBpm);
  const confidence = Math.max(0, Math.min(1, b / zero));
  if (bpm === null || confidence < limits.minConfidence) return { bpm: null, confidence };
  return { bpm: Math.round(bpm * 10) / 10, confidence };
}
