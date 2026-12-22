/**
 * ITU-R BS.1770-4 / EBU R128 measurement: K-weighted, gated integrated loudness and 4x oversampled true peak.
 * Pure math on `Float32Array`s. (The gain rules that use these numbers are in `core/automix/loudness.ts`.)
 *
 * Mono is measured as the same signal on left and right (how it is heard on speakers). More than two channels:
 * only the first two are measured (UNKNOWN: surround weighting is not implemented; the library holds stereo music).
 */

const BLOCK_MS = 400;
const STEP_MS = 100;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;
const LOUDNESS_OFFSET = -0.691;

interface Biquad {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/** The two K-weighting filters of BS.1770 for any sample rate (shelf, then high-pass). */
export function kWeightingFilters(sampleRate: number): readonly [Biquad, Biquad] {
  const shelfGainDb = 3.999843853973347;
  const shelfQ = 0.7071752369554196;
  const shelfFc = 1681.9744509555319;
  let k = Math.tan((Math.PI * shelfFc) / sampleRate);
  const vh = 10 ** (shelfGainDb / 20);
  const vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / shelfQ + k * k;
  const shelf: Biquad = {
    b0: (vh + (vb * k) / shelfQ + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / shelfQ + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / shelfQ + k * k) / a0,
  };
  const hpQ = 0.5003270373238773;
  const hpFc = 38.13547087602444;
  k = Math.tan((Math.PI * hpFc) / sampleRate);
  a0 = 1 + k / hpQ + k * k;
  const highPass: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / hpQ + k * k) / a0 };
  return [shelf, highPass];
}

/** Sum of the squared K-weighted samples in each 100 ms step, for one channel. */
function stepEnergies(samples: Float32Array, sampleRate: number, stepLen: number): Float64Array {
  const [shelf, hp] = kWeightingFilters(sampleRate);
  const steps = Math.floor(samples.length / stepLen);
  const out = new Float64Array(steps);
  let s1 = 0,
    s2 = 0,
    h1 = 0,
    h2 = 0; // transposed direct form II states
  const end = steps * stepLen;
  let acc = 0;
  for (let i = 0; i < end; i += 1) {
    const x = samples[i] ?? 0;
    const y = shelf.b0 * x + s1;
    s1 = shelf.b1 * x - shelf.a1 * y + s2;
    s2 = shelf.b2 * x - shelf.a2 * y;
    const z = hp.b0 * y + h1;
    h1 = hp.b1 * y - hp.a1 * z + h2;
    h2 = hp.b2 * y - hp.a2 * z;
    acc += z * z;
    if ((i + 1) % stepLen === 0) {
      out[(i + 1) / stepLen - 1] = acc;
      acc = 0;
    }
  }
  return out;
}

function lufsOfMeanSquare(meanSquare: number): number {
  return LOUDNESS_OFFSET + 10 * Math.log10(meanSquare);
}

/** Gated integrated loudness in LUFS, or null when there is nothing above the gates (silence, or under 400 ms). */
export function measureIntegratedLufs(channels: readonly Float32Array[], sampleRate: number): number | null {
  const left = channels[0];
  if (left === undefined || !(sampleRate > 0)) return null;
  const right = channels[1] ?? left;
  const stepLen = Math.round((sampleRate * STEP_MS) / 1000);
  const blockSteps = BLOCK_MS / STEP_MS;
  if (stepLen < 1) return null;
  const l = stepEnergies(left, sampleRate, stepLen);
  const r = right === left ? l : stepEnergies(right, sampleRate, stepLen);
  const blocks = l.length - blockSteps + 1;
  if (blocks < 1) return null;
  const blockLen = stepLen * blockSteps;
  const meanSquares: number[] = [];
  for (let b = 0; b < blocks; b += 1) {
    let sum = 0;
    for (let j = 0; j < blockSteps; j += 1) sum += (l[b + j] ?? 0) + (r[b + j] ?? 0);
    meanSquares.push(sum / blockLen);
  }
  return gatedLoudness(meanSquares);
}

/** Applies the two gates of BS.1770-4 (absolute, then 10 LU below the average of what passed) to the block powers. */
function gatedLoudness(meanSquares: readonly number[]): number | null {
  const aboveAbsolute = meanSquares.filter((m) => m > 0 && lufsOfMeanSquare(m) > ABSOLUTE_GATE_LUFS);
  if (aboveAbsolute.length === 0) return null;
  const relativeGate = lufsOfMeanSquare(mean(aboveAbsolute)) + RELATIVE_GATE_LU;
  const gated = aboveAbsolute.filter((m) => lufsOfMeanSquare(m) > relativeGate);
  return gated.length === 0 ? null : lufsOfMeanSquare(mean(gated));
}

function mean(values: readonly number[]): number {
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

const TAPS_PER_SIDE = 12;

/** Windowed-sinc taps for the three in-between points of a 4x oversampler (phase 1 to 3 of 4). */
function oversamplingTaps(): readonly Float64Array[] {
  const phases: Float64Array[] = [];
  for (let p = 1; p <= 3; p += 1) {
    const frac = p / 4;
    const taps = new Float64Array(TAPS_PER_SIDE * 2);
    let total = 0;
    for (let t = 0; t < taps.length; t += 1) {
      const x = t - (TAPS_PER_SIDE - 1) - frac; // distance from the new point, in input samples
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const window = 0.5 * (1 + Math.cos((Math.PI * x) / TAPS_PER_SIDE));
      taps[t] = sinc * window;
      total += taps[t] ?? 0;
    }
    for (let t = 0; t < taps.length; t += 1) taps[t] = (taps[t] ?? 0) / total;
    phases.push(taps);
  }
  return phases;
}

/** Highest true peak over all channels in dBTP, or null for digital silence. */
export function measureTruePeakDb(channels: readonly Float32Array[]): number | null {
  const taps = oversamplingTaps();
  let peak = 0;
  for (const ch of channels) {
    const n = ch.length;
    for (let i = 0; i < n; i += 1) {
      const a = Math.abs(ch[i] ?? 0);
      if (a > peak) peak = a;
    }
    for (let i = TAPS_PER_SIDE - 1; i < n - TAPS_PER_SIDE; i += 1) {
      for (const phase of taps) {
        let sum = 0;
        const base = i - (TAPS_PER_SIDE - 1);
        for (let t = 0; t < phase.length; t += 1) sum += (phase[t] ?? 0) * (ch[base + t] ?? 0);
        const a = Math.abs(sum);
        if (a > peak) peak = a;
      }
    }
  }
  return peak > 0 ? 20 * Math.log10(peak) : null;
}
