import type { LevelSource } from "./audioParts";

/** How loud the sound is right now, 0 to 100 (the top 60 dB under full scale), or `null` when it cannot be told. */
export function levelFrom(meter: LevelSource | null): number | null {
  if (meter === null) return null;
  const samples = new Float32Array(meter.fftSize);
  meter.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const db = 10 * Math.log10(sum / samples.length);
  return Number.isFinite(db) ? Math.min(100, Math.max(0, Math.round(((db + 60) / 60) * 100))) : 0;
}
