/**
 * The playback speed ratio that makes an incoming track's tempo match the
 * outgoing one (ADR 0001, decision 9). Pure; used by the transition planner.
 */

/** Safe minimum and maximum playback tempo ratios for beatmatching. */
export const MIN_BEATMATCH_TEMPO_RATIO = 0.92;
export const MAX_BEATMATCH_TEMPO_RATIO = 1.08;

/** Seed for how long the incoming track takes to ease back to its own speed after the overlap (ms). */
export const DEFAULT_TEMPO_RETURN_MS = 20_000;

/** What the ratio needs to know about a track. */
export interface TempoMeta {
  readonly bpm: number | null;
  readonly isJingle: boolean;
}

function hasUsableBpm(meta: TempoMeta): meta is TempoMeta & { readonly bpm: number } {
  return meta.bpm !== null && Number.isFinite(meta.bpm) && meta.bpm > 0;
}

/** Station-set limits for how far a track may be sped up or slowed to match tempo. */
export interface TempoRatioLimits {
  readonly min?: number;
  readonly max?: number;
}

function withinTempoLimits(ratio: number, limits: TempoRatioLimits): boolean {
  return ratio >= (limits.min ?? MIN_BEATMATCH_TEMPO_RATIO) && ratio <= (limits.max ?? MAX_BEATMATCH_TEMPO_RATIO);
}

export function computeBeatmatchTempoRatio(
  outgoing: TempoMeta,
  incoming: TempoMeta,
  allowTempoMatch: boolean,
  limits: TempoRatioLimits = {},
): { readonly tempoRatio: number; readonly isBeatmatched: boolean; readonly bestIncomingBpm: number | null } {
  if (!allowTempoMatch || outgoing.isJingle || incoming.isJingle || !hasUsableBpm(outgoing) || !hasUsableBpm(incoming)) {
    return { tempoRatio: 1, isBeatmatched: false, bestIncomingBpm: null };
  }

  const octaveFactors = [0.5, 1, 2];
  let bestIncomingBpm = incoming.bpm;
  let bestDiff = Math.abs(incoming.bpm - outgoing.bpm);

  for (const factor of octaveFactors) {
    const candidateBpm = incoming.bpm * factor;
    const diff = Math.abs(candidateBpm - outgoing.bpm);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIncomingBpm = candidateBpm;
    }
  }

  const rawRatio = outgoing.bpm / bestIncomingBpm;
  // A ratio outside the safe range cannot make the tempos match, so the pair is
  // not beatmatched. Claiming it is would align beat phase on the wrong tempo.
  if (!withinTempoLimits(rawRatio, limits)) {
    return { tempoRatio: 1, isBeatmatched: false, bestIncomingBpm: null };
  }
  return { tempoRatio: rawRatio, isBeatmatched: true, bestIncomingBpm };
}
