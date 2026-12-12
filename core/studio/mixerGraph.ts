/**
 * Live Studio mixer DSP parameter math (crossfader, EQ, PFL routing).
 *
 * Zero DOM or `AudioContext` globals: outputs pure gain scalars and routing
 * flags. The real audio graph is built in the app layer (Phase 4 step 4), against
 * actual WebAudio behaviour.
 */
import { gainDbToLinear } from "../automix/loudness";
import { type StudioCrossfadeCurve } from "./protocol";

export {
  computeVoiceLevellerParams,
  createTalkDetectorState,
  DEFAULT_TALK_DETECTOR_CONFIG,
  evaluateTalkDetector,
  type TalkDetectorConfig,
  type TalkDetectorPhase,
  type TalkDetectorState,
  type VoiceLevellerConfig,
  type VoiceLevellerParams,
} from "./talkDetector";

/** Safe dB clamp bounds for the 3-band channel equalizer. */
export const DEFAULT_EQ_MIN_DB = -24;
export const DEFAULT_EQ_MAX_DB = 12;

/** Stereo deck gains produced by the crossfader curve (`[0, 1]`). */
export interface CrossfaderGains {
  readonly deckAGain: number;
  readonly deckBGain: number;
}

/** Clamped dB and linear gain multipliers for low, mid, and high EQ bands. */
export interface ThreeBandEqGains {
  readonly lowDb: number;
  readonly midDb: number;
  readonly highDb: number;
  readonly lowLinear: number;
  readonly midLinear: number;
  readonly highLinear: number;
}

/** Cue/PFL isolation routing flags separating headphone cue from master output. */
export interface PflRoutingState {
  readonly deckAToMaster: true;
  readonly deckBToMaster: true;
  readonly deckAToCue: boolean;
  readonly deckBToCue: boolean;
  /** Strictly `false` so headphone cueing never leaks onto the live broadcast. */
  readonly cueToMaster: false;
  readonly cueActive: boolean;
  readonly cueMonitorMix: {
    readonly cueGain: number;
    readonly masterMonitorGain: number;
  };
}

function assertFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

/**
 * Computes normalized Deck A and Deck B linear gains (`[0, 1]`) for a
 * crossfader position in `[-1, 1]` using `"equal_power"`, `"linear"`, or `"cut"`.
 * Throws `RangeError` if `positionNormalized` is non-finite.
 */
export function computeCrossfaderGains(
  positionNormalized: number,
  curve: StudioCrossfadeCurve,
): CrossfaderGains {
  const pos = Math.max(-1, Math.min(1, assertFinite(positionNormalized, "positionNormalized")));
  const t = (pos + 1) / 2;

  if (curve === "linear") {
    return { deckAGain: 1 - t, deckBGain: t };
  }
  if (curve === "cut") {
    const deckAGain = pos <= 0.9 ? 1 : Math.max(0, (1 - pos) / 0.1);
    const deckBGain = pos >= -0.9 ? 1 : Math.max(0, (pos + 1) / 0.1);
    return { deckAGain, deckBGain };
  }
  const angle = t * (Math.PI / 2);
  return {
    deckAGain: Math.max(0, Math.cos(angle)),
    deckBGain: Math.max(0, Math.sin(angle)),
  };
}

/**
 * Clamps 3-band EQ gains to `[minDb, maxDb]` (defaults `[-24, 12]` dB) and
 * computes corresponding linear amplitude ratios.
 */
export function computeThreeBandEqGains(
  lowDb: number,
  midDb: number,
  highDb: number,
  minDb = DEFAULT_EQ_MIN_DB,
  maxDb = DEFAULT_EQ_MAX_DB,
): ThreeBandEqGains {
  const loBound = assertFinite(minDb, "minDb");
  const hiBound = assertFinite(maxDb, "maxDb");
  if (loBound > hiBound) {
    throw new RangeError("minDb must be <= maxDb");
  }
  const clampBand = (val: number, name: string): number =>
    Math.max(loBound, Math.min(hiBound, assertFinite(val, name)));

  const low = clampBand(lowDb, "lowDb");
  const mid = clampBand(midDb, "midDb");
  const high = clampBand(highDb, "highDb");
  return {
    lowDb: low,
    midDb: mid,
    highDb: high,
    lowLinear: gainDbToLinear(low),
    midLinear: gainDbToLinear(mid),
    highLinear: gainDbToLinear(high),
  };
}

/**
 * Computes PFL headphone routing flags, strictly isolating the cue bus from
 * the master program broadcast bus (`cueToMaster === false`).
 */
export function computePflRouting(
  deckAPfl: boolean,
  deckBPfl: boolean,
): PflRoutingState {
  const cueActive = deckAPfl || deckBPfl;
  return {
    deckAToMaster: true,
    deckBToMaster: true,
    deckAToCue: deckAPfl,
    deckBToCue: deckBPfl,
    cueToMaster: false,
    cueActive,
    cueMonitorMix: {
      cueGain: cueActive ? 1 : 0,
      masterMonitorGain: cueActive ? 0 : 1,
    },
  };
}
