/**
 * How energetic a track is, 0 to 1, so mixing can avoid jumping from a calm track to a loud busy one. A rule of thumb, not
 * a measurement of anything standard: mostly how loud the track is, partly how many sharp rises in level it has. Pure.
 */
import type { DecodedPcm } from "./options";

/** Loudness (LUFS) that counts as no energy and as full energy. */
const QUIET_LUFS = -30;
const LOUD_LUFS = -6;
/** Sharp rises per second that count as fully busy. */
const BUSY_RISES_PER_SECOND = 6;
/** A rise counts when the level of one 20 ms frame is this much above the one before. */
const RISE_RATIO = 1.3;

const clamp = (value: number): number => Math.max(0, Math.min(1, value));

function risesPerSecond(pcm: DecodedPcm): number {
  const length = pcm.channels[0]?.length ?? 0;
  const frame = Math.max(1, Math.round(pcm.sampleRate / 50));
  let previous = 0;
  let rises = 0;
  let rising = false;
  for (let at = 0; at + frame <= length; at += frame) {
    let sum = 0;
    for (const channel of pcm.channels) for (let i = at; i < at + frame; i += 1) sum += (channel[i] ?? 0) ** 2;
    const level = Math.sqrt(sum / (frame * pcm.channels.length));
    const up = level > 0.01 && level > previous * RISE_RATIO;
    if (up && !rising) rises += 1;
    rising = up;
    previous = level;
  }
  return length === 0 ? 0 : rises / (length / pcm.sampleRate);
}

/** Null for silence, which has no loudness. */
export function estimateEnergy(pcm: DecodedPcm, integratedLufs: number | null): number | null {
  if (integratedLufs === null) return null;
  const loud = clamp((integratedLufs - QUIET_LUFS) / (LOUD_LUFS - QUIET_LUFS));
  const busy = clamp(risesPerSecond(pcm) / BUSY_RISES_PER_SECOND);
  return Math.round((0.65 * loud + 0.35 * busy) * 100) / 100;
}
