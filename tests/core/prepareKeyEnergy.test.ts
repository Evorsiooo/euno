import { describe, expect, it } from "vitest";
import { analyzeTrack, camelotOf, estimateEnergy, estimateKey, estimateTempo } from "../../core/prepare";

const RATE = 22_050;
const tone = (frequencies: readonly number[], seconds: number, gain = 0.2) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) => frequencies.reduce((sum, f) => sum + gain * Math.sin((2 * Math.PI * f * i) / RATE), 0));
const pcm = (samples: Float32Array) => ({ sampleRate: RATE, channels: [samples] });
const limits = { analysisSeconds: 20, minCorrelation: 0.6 };
/** Chords one after another, two seconds each. */
const progression = (...chords: (readonly number[])[]) => {
  const parts = chords.map((chord) => tone(chord, 2));
  const out = new Float32Array(parts.length * parts[0]!.length);
  parts.forEach((part, i) => out.set(part, i * part.length));
  return pcm(out);
};
const [C4, D4, E4, F4, G4, A4, B4, C5, D5, E5] = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 587.33, 659.25];
const GS4 = 415.3;

describe("the key", () => {
  it("names keys as Camelot codes", () => {
    expect([camelotOf(0, false), camelotOf(9, true), camelotOf(7, false), camelotOf(5, false), camelotOf(4, true)]).toEqual(["8B", "8A", "9B", "7B", "9A"]);
  });
  it("finds C major and A minor from their chords", () => {
    expect(estimateKey(progression([C4, E4, G4], [F4, A4, C5], [G4, B4, D5], [C4, E4, G4]), limits)).toBe("8B");
    expect(estimateKey(progression([A4, C5, E5], [D4, F4, A4], [E4, GS4, B4], [A4, C5, E5]), limits)).toBe("8A");
  });
  it("reports no key for silence or for notes that fit none", () => {
    expect(estimateKey(pcm(new Float32Array(RATE * 5)), limits)).toBeNull();
    expect(estimateKey(progression([C4, E4, G4]), { ...limits, minCorrelation: 0.99 })).toBeNull();
  });
});

/** Short clicks every `periodSeconds`, the first at `firstSeconds`. */
const clicks = (periodSeconds: number, firstSeconds: number, seconds: number, gain = 0.8) => {
  const out = new Float32Array(RATE * seconds);
  for (let t = firstSeconds; t < seconds; t += periodSeconds) {
    const at = Math.round(t * RATE);
    for (let i = 0; i < 400 && at + i < out.length; i += 1) out[at + i] = gain * Math.sin(i) * (1 - i / 400);
  }
  return pcm(out);
};

describe("energy and the beat", () => {
  it("rates a loud busy track above a quiet steady one, and silence not at all", () => {
    const busy = estimateEnergy(clicks(0.25, 0, 10), -8)!;
    const calm = estimateEnergy(pcm(tone([220], 10, 0.05)), -24)!;
    expect(busy).toBeGreaterThan(0.8);
    expect(calm).toBeLessThan(0.3);
    expect(estimateEnergy(pcm(new Float32Array(RATE)), null)).toBeNull();
  });
  it("says where the beat falls", () => {
    const tempo = estimateTempo(clicks(0.5, 0.2, 30), { minBpm: 70, maxBpm: 180, analysisSeconds: 20, minConfidence: 0.15, minContrast: 0.1 });
    expect(tempo.bpm).toBeCloseTo(120, 0);
    expect(Math.abs(tempo.beatOffsetMs! - 200)).toBeLessThan(30);
  });
  // Seconds of analysis: under mutation-test instrumentation it runs past vitest's 5 s default.
  it("is all part of one analysis", { timeout: 60_000 }, () => {
    const found = analyzeTrack(clicks(0.5, 0.2, 30));
    expect(found.energy).not.toBeNull();
    expect(found.beatOffsetMs).not.toBeNull();
  });
});
