import { spawnSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { analyzeTrack, estimateTempo, findCuePoints, measureIntegratedLufs, measureTruePeakDb } from "../../core/prepare";

// These tests push millions of samples through hot loops. Mutation testing counts every step of those loops, which makes each
// test here 50 to 150 times slower (seconds, not milliseconds), past the 5 s default. Stryker has its own limit per mutant,
// so a mutant that loops for ever is still caught.
vi.setConfig({ testTimeout: 60_000 });

const RATE = 44_100;
const LIMITS = { minBpm: 70, maxBpm: 180, analysisSeconds: 90, minConfidence: 0.15, minContrast: 0.1 };
const CUE = { silenceDb: -50, fullLevelWithinDb: 6, smoothingMs: 1000 };

function sine(seconds: number, hz: number, amp: number, rate = RATE): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i += 1) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}
const db = (x: number): number => 10 ** (x / 20);

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Decaying 60 Hz kicks plus a little noise at the given tempo. */
function beats(bpm: number, seconds: number, noise = 0.01): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  const rnd = seeded(7);
  const gap = (60 / bpm) * RATE;
  for (let n = 0; n * gap < out.length; n += 1) {
    const at = Math.round(n * gap);
    for (let i = 0; i < 6000 && at + i < out.length; i += 1)
      out[at + i] = (out[at + i] ?? 0) + 0.8 * Math.exp(-i / 900) * Math.sin((2 * Math.PI * 60 * i) / RATE);
  }
  for (let i = 0; i < out.length; i += 1) out[i] = (out[i] ?? 0) + noise * (rnd() - 0.5);
  return out;
}

describe("loudness", () => {
  it("measures a -23 dBFS 1 kHz stereo sine as about -23 LUFS (EBU Tech 3341 style check)", () => {
    const s = sine(10, 1000, db(-23));
    expect(measureIntegratedLufs([s, s], RATE)).toBeCloseTo(-23, 0);
  });
  it("is the same at 48 kHz and treats mono like the same sound on both sides", () => {
    const s = sine(10, 1000, db(-23), 48_000);
    expect(measureIntegratedLufs([s, s], 48_000)).toBeCloseTo(-23, 0);
    expect(measureIntegratedLufs([s], 48_000)).toBeCloseTo(-23, 0);
  });
  it("gives null for silence and for audio shorter than 400 ms", () => {
    expect(measureIntegratedLufs([new Float32Array(RATE * 5)], RATE)).toBeNull();
    expect(measureIntegratedLufs([sine(0.3, 1000, 0.5)], RATE)).toBeNull();
    expect(measureIntegratedLufs([], RATE)).toBeNull();
  });
  it("ignores long silence (gating): a quiet gap does not lower the result", () => {
    const tone = sine(6, 1000, db(-23));
    const mixed = new Float32Array(tone.length * 2);
    mixed.set(tone, 0);
    mixed.set(tone, tone.length);
    const gapped = new Float32Array(tone.length * 3);
    gapped.set(tone, 0);
    gapped.set(tone, tone.length * 2);
    // The 400 ms blocks that straddle the gap edges are part tone, part silence and still pass the relative gate, so a small difference is real.
    expect(Math.abs((measureIntegratedLufs([gapped], RATE) ?? 0) - (measureIntegratedLufs([mixed], RATE) ?? 0))).toBeLessThan(0.2);
  });
  it("agrees with ffmpeg's ebur128 on a noisy test signal when ffmpeg is installed", () => {
    const rnd = seeded(3);
    const n = RATE * 10;
    const l = new Float32Array(n),
      r = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const env = 0.3 + 0.2 * Math.sin((2 * Math.PI * i) / (RATE * 2.5));
      l[i] = env * (Math.sin((2 * Math.PI * 220 * i) / RATE) * 0.6 + (rnd() - 0.5) * 0.3);
      r[i] = env * (Math.sin((2 * Math.PI * 330 * i) / RATE) * 0.6 + (rnd() - 0.5) * 0.3);
    }
    const bytes = Buffer.alloc(n * 8);
    for (let i = 0; i < n; i += 1) {
      bytes.writeFloatLE(l[i] ?? 0, i * 8);
      bytes.writeFloatLE(r[i] ?? 0, i * 8 + 4);
    }
    const run = spawnSync("ffmpeg", ["-hide_banner", "-f", "f32le", "-ar", String(RATE), "-ac", "2", "-i", "-", "-af", "ebur128", "-f", "null", "-"], {
      input: bytes,
      encoding: "utf8",
    });
    if (run.error !== undefined) return; // ffmpeg is not installed here
    // ebur128 prints its summary on stderr.
    const out = run.stderr;
    // The summary at the end ("Integrated loudness:  I: -14.4 LUFS") is the last such figure; earlier lines are running values.
    const match = [...out.matchAll(/I:\s+(-?\d+\.\d+) LUFS/g)].at(-1) ?? null;
    expect(match).not.toBeNull();
    if (match === null) return;
    expect(measureIntegratedLufs([l, r], RATE)).toBeCloseTo(Number(match[1]), 0);
  });
});

describe("true peak", () => {
  it("finds the peak between samples that the sample peak misses", () => {
    // a sine at a quarter of the sample rate with a 45 degree phase: every sample is +-0.707 but the wave reaches 1
    const s = new Float32Array(4096);
    for (let i = 0; i < s.length; i += 1) s[i] = Math.sin((Math.PI / 2) * i + Math.PI / 4);
    const tp = measureTruePeakDb([s]);
    expect(tp).not.toBeNull();
    expect(tp ?? -99).toBeGreaterThan(-0.5);
    expect(tp ?? 99).toBeLessThan(0.5);
  });
  it("is null for silence and a plain peak for a slow wave", () => {
    expect(measureTruePeakDb([new Float32Array(100)])).toBeNull();
    expect(measureTruePeakDb([sine(1, 100, 0.5)])).toBeCloseTo(-6.02, 1);
  });
});

describe("tempo", () => {
  for (const bpm of [90, 120, 128, 140]) {
    it(`finds ${bpm} BPM within 1 BPM`, () => {
      const t = estimateTempo({ sampleRate: RATE, channels: [beats(bpm, 40)] }, LIMITS);
      expect(t.bpm).not.toBeNull();
      expect(Math.abs((t.bpm ?? 0) - bpm)).toBeLessThan(1);
      expect(t.confidence).toBeGreaterThan(0.15);
    });
  }
  it("folds into the allowed range (60 BPM reported as 120 when the minimum is 70)", () => {
    const t = estimateTempo({ sampleRate: RATE, channels: [beats(60, 40)] }, LIMITS);
    expect(t.bpm ?? 0).toBeGreaterThanOrEqual(70);
  });
  it("gives no tempo for a steady tone, for noise and for very short audio", () => {
    expect(estimateTempo({ sampleRate: RATE, channels: [sine(30, 440, 0.5)] }, LIMITS).bpm).toBeNull();
    const rnd = seeded(11);
    const noise = Float32Array.from({ length: RATE * 30 }, () => rnd() - 0.5);
    expect(estimateTempo({ sampleRate: RATE, channels: [noise] }, LIMITS).bpm).toBeNull();
    expect(estimateTempo({ sampleRate: RATE, channels: [sine(1, 440, 0.5)] }, LIMITS).bpm).toBeNull();
    expect(estimateTempo({ sampleRate: RATE, channels: [] }, LIMITS).bpm).toBeNull();
  });
  it("rejects a bad range", () => {
    expect(estimateTempo({ sampleRate: RATE, channels: [beats(120, 20)] }, { ...LIMITS, minBpm: 200, maxBpm: 100 }).bpm).toBeNull();
  });
});

describe("cue points", () => {
  it("finds start, intro, outro and end of quiet-loud-quiet audio", () => {
    // 2 s silence, 4 s quiet intro (-30 dBFS), 10 s full (-10), 4 s quiet outro (-30), 2 s silence
    const parts = [
      new Float32Array(RATE * 2),
      sine(4, 440, db(-30) * 1.414),
      sine(10, 440, db(-10) * 1.414),
      sine(4, 440, db(-30) * 1.414),
      new Float32Array(RATE * 2),
    ];
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    const c = findCuePoints({ sampleRate: RATE, channels: [all] }, CUE);
    expect(c.startMs).toBeCloseTo(2000, -2);
    expect(c.introMs ?? 0).toBeGreaterThan(5000);
    expect(c.introMs ?? 0).toBeLessThan(6100);
    expect(c.outroMs ?? 0).toBeGreaterThan(15900);
    expect(c.outroMs ?? 0).toBeLessThan(16100);
    expect(c.endMs).toBeCloseTo(20000, -2);
  });
  it("keeps the marks in order, inside the track, for even audio", () => {
    const c = findCuePoints({ sampleRate: RATE, channels: [sine(10, 440, 0.5)] }, CUE);
    expect(c).toEqual({ startMs: 0, introMs: 0, outroMs: 10000, endMs: 10000 });
  });
  it("gives all null for silence, empty audio and a clip shorter than one window", () => {
    const none = { startMs: null, introMs: null, outroMs: null, endMs: null };
    expect(findCuePoints({ sampleRate: RATE, channels: [new Float32Array(RATE)] }, CUE)).toEqual(none);
    expect(findCuePoints({ sampleRate: RATE, channels: [] }, CUE)).toEqual(none);
    const tiny = findCuePoints({ sampleRate: RATE, channels: [sine(0.01, 440, 0.5)] }, CUE);
    expect(tiny.endMs).toBeLessThanOrEqual(10);
  });
});

describe("analyzeTrack", () => {
  it("returns every figure for a beat with a loud body", () => {
    // 10 s (20 beats): every sample goes through every measure, so length is what this test costs, and mutation testing runs it often.
    const b = beats(120, 10);
    const a = analyzeTrack({ sampleRate: RATE, channels: [b, b] });
    expect(a.durationMs).toBe(10_000);
    expect(Math.abs((a.bpm ?? 0) - 120)).toBeLessThan(1);
    expect(a.integratedLufs).not.toBeNull();
    expect(a.truePeakDb).not.toBeNull();
    expect(a.cues.startMs).not.toBeNull();
  });
  it("copes with an empty track", () => {
    const a = analyzeTrack({ sampleRate: RATE, channels: [new Float32Array(0)] });
    expect(a).toMatchObject({ durationMs: 0, bpm: null, integratedLufs: null, truePeakDb: null });
  });
});
