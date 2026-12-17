/**
 * Cue points from the loudness over time: start (first sound), intro (the track reaches its usual loud level and stays there for a short
 * run), outro (the last such run ends) and end (last sound). Pure; whole milliseconds.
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
    let sum = 0;
    let n = 0;
    const to = Math.min(first.length, (w + 1) * size);
    for (const ch of pcm.channels) {
      for (let i = w * size; i < to; i += 1) {
        const x = ch[i] ?? 0;
        sum += x * x;
        n += 1;
      }
    }
    out[w] = n === 0 || sum === 0 ? -Infinity : 10 * Math.log10(sum / n);
  }
  return out;
}

/** The level most of the track's sound reaches: the 75th percentile of the windows that count as sound. */
function usualLevel(levels: Float64Array, from: number, to: number, silenceDb: number): number {
  const sound = Array.from(levels.subarray(from, to + 1))
    .filter((v) => v > silenceDb)
    .sort((a, b) => a - b);
  return sound[Math.floor((sound.length - 1) * 0.75)] ?? silenceDb;
}

/** True when `run` windows from `from` are all at or above `threshold`. */
function holds(levels: Float64Array, from: number, run: number, threshold: number): boolean {
  for (let k = 0; k < run; k += 1) {
    if ((levels[from + k] ?? -Infinity) < threshold) return false;
  }
  return true;
}

/** Window numbers of the first and last sound, the intro and the outro; null when the track has no sound. */
function markWindows(
  levels: Float64Array,
  limits: CueLimits,
): { readonly loud: number; readonly intro: number; readonly outro: number; readonly last: number } | null {
  const loud = levels.findIndex((v) => v > limits.silenceDb);
  if (loud < 0) return null;
  let last = levels.length - 1;
  while (last > loud && !((levels[last] ?? -Infinity) > limits.silenceDb)) last -= 1;
  const threshold = Math.max(limits.silenceDb, usualLevel(levels, loud, last, limits.silenceDb) - limits.fullLevelWithinDb);
  // A mark needs the level to hold for a short run of windows (half the smoothing time), so one loud click or a fade tail does not move it.
  const run = Math.max(1, Math.round(limits.smoothingMs / WINDOW_MS / 2));
  let intro = loud;
  while (intro <= last - run + 1 && !holds(levels, intro, run, threshold)) intro += 1;
  if (intro > last - run + 1) intro = loud;
  let outro = last;
  while (outro >= intro + run - 1 && !holds(levels, outro - run + 1, run, threshold)) outro -= 1;
  if (outro < intro + run - 1) outro = last;
  return { loud, intro, outro, last };
}

export function findCuePoints(pcm: DecodedPcm, limits: CueLimits): PreparedCues {
  const levels = windowLevelsDb(pcm);
  const marks = markWindows(levels, limits);
  if (marks === null) return NO_CUES;
  const ms = (w: number): number => Math.round(w * WINDOW_MS);
  const durationMs = Math.round(((pcm.channels[0]?.length ?? 0) / pcm.sampleRate) * 1000);
  const endMs = Math.min(durationMs, ms(marks.last + 1));
  const startMs = ms(marks.loud);
  const introMs = Math.min(endMs, Math.max(startMs, ms(marks.intro)));
  const outroMs = Math.min(endMs, Math.max(introMs, ms(marks.outro + 1)));
  return { startMs, introMs, outroMs, endMs };
}
