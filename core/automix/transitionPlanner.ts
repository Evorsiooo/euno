/**
 * Clean-room Automix transition planner and deterministic zero-listener
 * Virtual On-Air Cursor math.
 *
 * All timeline offsets and durations are computed in exact integer milliseconds
 * from Admin `Prepare` cue metadata without listener-side audio decoding.
 */
import { clampInteger, toSafeIntegerMs } from "../clock/serverClock";
import {
  type TierCapabilities,
  type TierCrossfadeMode,
} from "../tiering/deviceTierLadder";
import { computeLoudnessGainLinear, DEFAULT_TARGET_LUFS, type LoudnessLimits } from "./loudness";

/** Default crossfade overlap duration in integer milliseconds. */
export const DEFAULT_CROSSFADE_MS = 4_000;

/** Maximum crossfade duration allowed on the `"minimal"` device tier (ms). */
export const MINIMAL_TIER_MAX_CROSSFADE_MS = 250;

/** Safe minimum and maximum playback tempo ratios for beatmatching. */
export const MIN_BEATMATCH_TEMPO_RATIO = 0.92;
export const MAX_BEATMATCH_TEMPO_RATIO = 1.08;

/** Curve shape applied across the outgoing/incoming crossfade window. */
export type AutomixCurve = TierCrossfadeMode;

/** Pre-analyzed cue, beatgrid, and loudness metadata produced by Admin `Prepare`. */
export interface PreparedTrackCueMeta {
  readonly trackId: string;
  /** Exact track duration in integer milliseconds (`> 0`). */
  readonly durationMs: number;
  readonly bpm: number | null;
  /** Offset of the first downbeat in integer milliseconds, or `null`. */
  readonly beatOffsetMs: number | null;
  readonly cueInMs: number | null;
  readonly cueOutMs: number | null;
  readonly introEndMs: number | null;
  readonly outroStartMs: number | null;
  readonly integratedLufs: number | null;
  readonly truePeakDb: number | null;
  readonly allowLoopMix: boolean;
  readonly isJingle: boolean;
}

/** Inputs to `planAutomixTransition`. */
export interface PlanAutomixTransitionInput {
  readonly outgoing: PreparedTrackCueMeta;
  readonly incoming: PreparedTrackCueMeta;
  readonly tierCapabilities: TierCapabilities;
  /** Target loudness in LUFS. Defaults to `-14` LUFS. */
  readonly targetLufs?: number;
  /** Requested crossfade duration in integer ms. Defaults to `4000` ms. */
  readonly defaultCrossfadeMs?: number;
  /** Optional override for minimal-tier crossfade cap in ms. Defaults to `250` ms. */
  readonly minimalMaxCrossfadeMs?: number;
  /** Station limits for tempo matching. Default {@link MIN_BEATMATCH_TEMPO_RATIO} and {@link MAX_BEATMATCH_TEMPO_RATIO}. */
  readonly minTempoRatio?: number;
  readonly maxTempoRatio?: number;
  /** Station loudness limits; each defaults to the loudness module's default. */
  readonly loudnessLimits?: LoudnessLimits;
}

/** Deterministic transition execution plan in exact integer milliseconds. */
export interface AutomixTransitionPlan {
  readonly outgoingTrackId: string;
  readonly incomingTrackId: string;
  /** Exact offset in outgoing track (ms) where incoming starts and fade begins. */
  readonly outgoingFadeStartMs: number;
  /** Exact offset in outgoing track (ms) where outgoing finishes fading out. */
  readonly outgoingCueOutMs: number;
  /** Exact offset in incoming track (ms) where incoming playback starts. */
  readonly incomingCueInMs: number;
  /** Exact offset in incoming track (ms) where incoming reaches full gain. */
  readonly incomingFadeEndMs: number;
  /** Exact crossfade overlap duration in integer milliseconds (`>= 0`). */
  readonly crossfadeMs: number;
  readonly curve: AutomixCurve;
  /** Clamped playback rate multiplier for incoming track (`1` when disabled). */
  readonly incomingTempoRatio: number;
  readonly isBeatmatched: boolean;
  /** Forward beat-phase cue adjustment in integer ms applied to `incomingCueInMs` (`0` when unaligned). */
  readonly beatPhaseOffsetMs: number;
  readonly outgoingGainLinear: number;
  readonly incomingGainLinear: number;
}

/** Schedule item for zero-listener deterministic virtual cursor calculation. */
export interface VirtualScheduleItem {
  readonly trackId: string;
  /** Exact track duration in integer milliseconds (`> 0`). */
  readonly durationMs: number;
  readonly cueInMs?: number;
  readonly cueOutMs?: number;
  readonly overlapMs?: number;
}

/** Deterministic playback position when zero listeners are active. */
export interface VirtualOnAirCursor {
  readonly itemIndex: number;
  readonly trackId: string;
  /** UTC epoch timestamp (integer ms) when the current item started. */
  readonly trackStartUtcMs: number;
  /** Elapsed offset into the track from `0` (integer ms). */
  readonly elapsedMs: number;
  /** Remaining duration until `cueOutMs` / transition advance (integer ms). */
  readonly remainingMs: number;
  /** Total modular loop duration across all schedule items (integer ms). */
  readonly loopDurationMs: number;
}

/** Inputs for {@link resolveTransitionExecution}. */
export interface TransitionExecutionInput {
  /** Overlap the schedule leaves between the two items, in integer ms. */
  readonly overlapMs: number;
  readonly outgoingIsJingle: boolean;
  readonly incomingIsJingle: boolean;
  readonly tierCapabilities: TierCapabilities;
  /** Crossfade cap for the `"hard_cut"` tier mode. Defaults to {@link MINIMAL_TIER_MAX_CROSSFADE_MS}. */
  readonly minimalMaxCrossfadeMs?: number;
}

/**
 * The one place that decides how long a crossfade really is and which curve it
 * uses on a given device. Used by the server-side planner and by the listener
 * playback machine, so both always agree.
 *
 * - Jingles are always a hard cut with no overlap.
 * - On the `"hard_cut"` tier mode the overlap is capped (default 250 ms).
 */
export function resolveTransitionExecution(input: TransitionExecutionInput): {
  readonly fadeMs: number;
  readonly curve: AutomixCurve;
} {
  if (input.outgoingIsJingle || input.incomingIsJingle) {
    return { fadeMs: 0, curve: "hard_cut" };
  }
  const overlapMs = Math.max(0, Math.round(input.overlapMs));
  const curve = input.tierCapabilities.crossfadeMode;
  if (curve === "hard_cut") {
    return { fadeMs: Math.min(overlapMs, input.minimalMaxCrossfadeMs ?? MINIMAL_TIER_MAX_CROSSFADE_MS), curve };
  }
  return { fadeMs: overlapMs, curve };
}

function hasUsableBpm(meta: PreparedTrackCueMeta): meta is PreparedTrackCueMeta & { readonly bpm: number } {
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

function computeBeatmatchTempoRatio(
  outgoing: PreparedTrackCueMeta,
  incoming: PreparedTrackCueMeta,
  allowBeatmatchTimeStretch: boolean,
  limits: TempoRatioLimits = {},
): { readonly tempoRatio: number; readonly isBeatmatched: boolean; readonly bestIncomingBpm: number | null } {
  if (!allowBeatmatchTimeStretch || outgoing.isJingle || incoming.isJingle || !hasUsableBpm(outgoing) || !hasUsableBpm(incoming)) {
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

function positiveMod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

interface BeatPhaseAlignInput {
  readonly isBeatmatched: boolean;
  readonly outgoing: PreparedTrackCueMeta;
  readonly incoming: PreparedTrackCueMeta;
  readonly bestIncomingBpm: number | null;
  readonly outgoingFadeStartMs: number;
  readonly baseIncomingCueInMs: number;
  readonly maxForwardShiftMs: number;
}

function computeBeatPhaseOffsetMs(params: BeatPhaseAlignInput): number {
  const { isBeatmatched, outgoing, incoming, bestIncomingBpm } = params;
  if (!isBeatmatched || bestIncomingBpm === null || outgoing.bpm === null || outgoing.beatOffsetMs === null || incoming.beatOffsetMs === null) {
    return 0;
  }
  const outBeatOffsetMs = toSafeIntegerMs(outgoing.beatOffsetMs, "outgoing.beatOffsetMs");
  const inBeatOffsetMs = toSafeIntegerMs(incoming.beatOffsetMs, "incoming.beatOffsetMs");
  if (params.maxForwardShiftMs <= 0) {
    return 0;
  }
  const outPeriodMs = 60_000 / outgoing.bpm;
  const inPeriodMs = 60_000 / bestIncomingBpm;
  const outPhase = positiveMod(params.outgoingFadeStartMs - outBeatOffsetMs, outPeriodMs) / outPeriodMs;
  const inPhase = positiveMod(params.baseIncomingCueInMs - inBeatOffsetMs, inPeriodMs) / inPeriodMs;
  const shiftMs = Math.round(positiveMod(outPhase - inPhase, 1) * inPeriodMs);
  const boundedShiftMs = shiftMs >= Math.round(inPeriodMs) ? 0 : shiftMs;
  return boundedShiftMs <= params.maxForwardShiftMs ? boundedShiftMs : 0;
}

function resolveCrossfadeBounds(
  outgoing: PreparedTrackCueMeta,
  incoming: PreparedTrackCueMeta,
): {
  readonly outgoingCueOutMs: number;
  readonly incomingCueInMs: number;
  readonly inWindowEndMs: number;
  readonly inDurationMs: number;
  readonly maxAvailableCrossfadeMs: number;
} {
  const outDurationMs = toSafeIntegerMs(outgoing.durationMs, "outgoing.durationMs");
  const inDurationMs = toSafeIntegerMs(incoming.durationMs, "incoming.durationMs");
  if (outDurationMs <= 0 || inDurationMs <= 0) {
    throw new RangeError("Track durationMs must be > 0");
  }

  const outgoingCueOutMs =
    outgoing.cueOutMs !== null
      ? clampInteger(outgoing.cueOutMs, 1, outDurationMs)
      : outDurationMs;
  const outgoingCueInMs =
    outgoing.cueInMs !== null
      ? clampInteger(outgoing.cueInMs, 0, Math.max(0, outgoingCueOutMs - 1))
      : 0;
  const incomingCueInMs =
    incoming.cueInMs !== null
      ? clampInteger(incoming.cueInMs, 0, Math.max(0, inDurationMs - 1))
      : 0;

  const outWindowMs =
    outgoing.outroStartMs !== null && !outgoing.allowLoopMix
      ? outgoingCueOutMs - clampInteger(outgoing.outroStartMs, outgoingCueInMs, outgoingCueOutMs)
      : outgoingCueOutMs - outgoingCueInMs;

  const inWindowEndMs =
    incoming.introEndMs !== null && !incoming.allowLoopMix
      ? clampInteger(incoming.introEndMs, incomingCueInMs, inDurationMs)
      : inDurationMs;
  const inWindowMs = inWindowEndMs - incomingCueInMs;

  return {
    outgoingCueOutMs,
    incomingCueInMs,
    inWindowEndMs,
    inDurationMs,
    maxAvailableCrossfadeMs: Math.max(0, Math.min(outWindowMs, inWindowMs)),
  };
}

/**
 * Plans a deterministic Automix transition between `outgoing` and `incoming`
 * tracks using exact integer-ms cue alignment, tier-gated beatmatching,
 * curve selection, and loudness normalization.
 *
 * Guarantees:
 * - Never enables beatmatch time-stretching for jingles, missing BPMs, or
 *   when `tierCapabilities.allowBeatmatchTimeStretch === false`.
 * - Clamps crossfade duration for `"minimal"` tier (`crossfadeMode === "hard_cut"`).
 * - Throws `RangeError` if track durations or crossfade durations are invalid.
 */
export function planAutomixTransition(input: PlanAutomixTransitionInput): AutomixTransitionPlan {
  const { outgoing, incoming, tierCapabilities } = input;
  const targetLufs = input.targetLufs ?? DEFAULT_TARGET_LUFS;
  const requestedCrossfadeMs = toSafeIntegerMs(input.defaultCrossfadeMs ?? DEFAULT_CROSSFADE_MS, "defaultCrossfadeMs");
  const minimalMaxMs = toSafeIntegerMs(input.minimalMaxCrossfadeMs ?? MINIMAL_TIER_MAX_CROSSFADE_MS, "minimalMaxCrossfadeMs");
  if (requestedCrossfadeMs < 0 || minimalMaxMs < 0) {
    throw new RangeError("Crossfade durations must be non-negative");
  }

  const bounds = resolveCrossfadeBounds(outgoing, incoming);
  const { fadeMs: desiredMs, curve } = resolveTransitionExecution({
    overlapMs: requestedCrossfadeMs,
    outgoingIsJingle: outgoing.isJingle,
    incomingIsJingle: incoming.isJingle,
    tierCapabilities,
    minimalMaxCrossfadeMs: minimalMaxMs,
  });

  const crossfadeMs = clampInteger(desiredMs, 0, bounds.maxAvailableCrossfadeMs);
  const outgoingFadeStartMs = bounds.outgoingCueOutMs - crossfadeMs;
  const { tempoRatio, isBeatmatched, bestIncomingBpm } = computeBeatmatchTempoRatio(
    outgoing,
    incoming,
    tierCapabilities.allowBeatmatchTimeStretch,
    { ...(input.minTempoRatio === undefined ? {} : { min: input.minTempoRatio }), ...(input.maxTempoRatio === undefined ? {} : { max: input.maxTempoRatio }) },
  );
  const maxCueBoundMs = Math.min(bounds.inWindowEndMs - crossfadeMs, bounds.inDurationMs - 1);
  const beatPhaseOffsetMs = computeBeatPhaseOffsetMs({
    isBeatmatched, outgoing, incoming, bestIncomingBpm, outgoingFadeStartMs,
    baseIncomingCueInMs: bounds.incomingCueInMs,
    maxForwardShiftMs: Math.max(0, maxCueBoundMs - bounds.incomingCueInMs),
  });
  const incomingCueInMs = bounds.incomingCueInMs + beatPhaseOffsetMs;
  const incomingFadeEndMs = incomingCueInMs + crossfadeMs;

  return {
    outgoingTrackId: outgoing.trackId, incomingTrackId: incoming.trackId,
    outgoingFadeStartMs, outgoingCueOutMs: bounds.outgoingCueOutMs,
    incomingCueInMs, incomingFadeEndMs, crossfadeMs, curve,
    incomingTempoRatio: tempoRatio, isBeatmatched, beatPhaseOffsetMs,
    outgoingGainLinear: computeLoudnessGainLinear({ integratedLufs: outgoing.integratedLufs, truePeakDb: outgoing.truePeakDb, targetLufs, ...input.loudnessLimits }),
    incomingGainLinear: computeLoudnessGainLinear({ integratedLufs: incoming.integratedLufs, truePeakDb: incoming.truePeakDb, targetLufs, ...input.loudnessLimits }),
  };
}

function resolveVirtualAdvanceMs(item: VirtualScheduleItem): {
  readonly cueInMs: number;
  readonly cueOutMs: number;
  readonly advanceMs: number;
} {
  const durationMs = toSafeIntegerMs(item.durationMs, "item.durationMs");
  if (durationMs <= 0) {
    throw new RangeError("Schedule item durationMs must be > 0");
  }
  const cueInMs = clampInteger(item.cueInMs ?? 0, 0, Math.max(0, durationMs - 1));
  const cueOutMs = clampInteger(item.cueOutMs ?? durationMs, cueInMs + 1, durationMs);
  const spanMs = cueOutMs - cueInMs;
  const overlapMs = clampInteger(item.overlapMs ?? 0, 0, Math.max(0, spanMs - 1));
  return {
    cueInMs,
    cueOutMs,
    advanceMs: Math.max(1, spanMs - overlapMs),
  };
}

/**
 * Computes a deterministic Virtual On-Air Cursor over a looped schedule when
 * zero listeners are active, requiring zero background compute or DB writes.
 *
 * Returns `null` if `scheduleItems` is empty.
 * Throws `RangeError` if timestamps are non-finite or any `durationMs <= 0`.
 */
export function computeVirtualOnAirCursor(
  scheduleItems: readonly VirtualScheduleItem[],
  nowUtcMs: number,
  anchorUtcMs = 0,
): VirtualOnAirCursor | null {
  if (scheduleItems.length === 0) {
    return null;
  }
  const nowMs = toSafeIntegerMs(nowUtcMs, "nowUtcMs");
  const anchorMs = toSafeIntegerMs(anchorUtcMs, "anchorUtcMs");

  const resolved = scheduleItems.map(resolveVirtualAdvanceMs);
  let loopDurationMs = 0;
  for (const entry of resolved) {
    loopDurationMs += entry.advanceMs;
  }

  const deltaMs = nowMs - anchorMs;
  const posInLoop = ((deltaMs % loopDurationMs) + loopDurationMs) % loopDurationMs;

  let cursorMs = 0;
  for (let i = 0; i < scheduleItems.length; i += 1) {
    const item = scheduleItems[i] as VirtualScheduleItem;
    const timing = resolved[i] as ReturnType<typeof resolveVirtualAdvanceMs>;
    if (posInLoop < cursorMs + timing.advanceMs) {
      const elapsedInStep = posInLoop - cursorMs;
      return {
        itemIndex: i,
        trackId: item.trackId,
        trackStartUtcMs: nowMs - elapsedInStep,
        elapsedMs: timing.cueInMs + elapsedInStep,
        remainingMs: Math.max(0, timing.cueOutMs - (timing.cueInMs + elapsedInStep)),
        loopDurationMs,
      };
    }
    cursorMs += timing.advanceMs;
  }

  return null;
}
