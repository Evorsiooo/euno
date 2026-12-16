/**
 * Cue points from the loudness over time: start (first sound), intro (the track reaches its usual loud level),
 * outro (the last time it is at that level) and end (last sound). Pure; whole milliseconds.
 */
import type { DecodedPcm, PreparedCues } from "./options";

const WINDOW_MS = 50;

export interface CueLimits {
  readonly silenceDb: number;
  readonly fullLevelWithinDb: number;
  readonly smoothingMs: number;
}

const NO_CUES: PreparedCues = { startMs: null, introMs: null, outroMs: null, endMs: null };

/** Level (dBFS RMS, all channels) of each 50 ms window. */
function windowLevelsDb(pcm: DecodedPcm): Float64Array {
  const first = pcm.channels[0];
  if (first === undefined) return new Float64Array(0);
  const size = Math.max(1, Math.round((pcm.sampleRate * WINDOW_MS) / 1000));
  const count = Math.ceil(first.length / size);
  const out = new Float64Array(count);
  for (let w = 0; w < count; w += 1) {
    let sum = 0, n = 0;
    const to = Math.min(first.length, (w + 1) * size);
    for (const ch of pcm.channels) for (let i = w * size; i < to; i += 1) { const x = ch[i] ?? 0; sum += x * x; n += 1; }
    out[w] = n === 0 || sum === 0 ? -Infinity : 10 * Math.log10(sum / n);
  }
  return out;
}

export function findCuePoints(pcm: DecodedPcm, limits: CueLimits): PreparedCues {
  const levels = windowLevelsDb(pcm);
  const loud = levels.findIndex((v) => v > limits.silenceDb);
  if (loud < 0) return NO_CUES;
  let last = levels.length - 1;
  while (last > loud && !((levels[last] ?? -Infinity) > limits.silenceDb)) last -= 1;
  // the usual loud level: the 75th percentile of the windows that count as sound
  const sound = Array.from(levels.subarray(loud, last + 1)).filter((v) => v > limits.silenceDb).sort((a, b) => a - b);
  const usual = sound[Math.floor((sound.length - 1) * 0.75)] ?? limits.silenceDb;
  const threshold = Math.max(limits.silenceDb, usual - limits.fullLevelWithinDb);
  const span = Math.max(1, Math.round(limits.smoothingMs / WINDOW_MS));
  // smoothed level = mean power over `span` windows, starting at each window
  const power = Array.from(levels, (v) => (v === -Infinity ? 0 : 10 ** (v / 10)));
  const smooth = (w: number): number => {
    let s = 0;
    for (let k = 0; k < span; k += 1) s += power[w + k] ?? 0;
    return s / span > 0 ? 10 * Math.log10(s / span) : -Infinity;
  };
  let intro = loud;
  while (intro < last && smooth(intro) < threshold) intro += 1;
  let outro = last;
  while (outro > intro && smooth(outro - span + 1 < 0 ? 0 : outro - span + 1) < threshold) outro -= 1;
  const ms = (w: number): number => Math.round(w * WINDOW_MS);
  const durationMs = Math.round(((pcm.channels[0]?.length ?? 0) / pcm.sampleRate) * 1000);
  const endMs = Math.min(durationMs, ms(last + 1));
  const startMs = ms(loud);
  const introMs = Math.min(endMs, Math.max(startMs, ms(intro)));
  const outroMs = Math.min(endMs, Math.max(introMs, ms(outro + 1)));
  return { startMs, introMs, outroMs, endMs };
}
