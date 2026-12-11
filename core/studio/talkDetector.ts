/**
 * Pure Voice-over-AutoDJ `TalkDetector` state machine and `VoiceLeveller`
 * compressor parameter math.
 */
import { gainDbToLinear } from "../automix/loudness";
import { toSafeIntegerMs } from "../clock/serverClock";

/** Hysteresis phase of the Voice-over-AutoDJ talk detector. */
export type TalkDetectorPhase = "idle" | "attack" | "talking" | "hold" | "release";

/** Configuration for speech-triggered AutoDJ bed ducking. */
export interface TalkDetectorConfig {
  /** Level in dBFS above which speech onset begins (`openThresholdDb`). */
  readonly openThresholdDb: number;
  /** Lower hysteresis level in dBFS below which hold countdown starts. */
  readonly closeThresholdDb: number;
  /** Minimum sustained speech duration in integer ms before full ducking. */
  readonly attackMs: number;
  /** Hangover duration in integer ms across brief speech pauses. */
  readonly holdMs: number;
  /** Smooth recovery ramp duration in integer ms back to unity bed gain. */
  readonly releaseMs: number;
  /** Target linear gain for AutoDJ bed while talking (`[0, 1]`). */
  readonly duckGainLinear: number;
}

/** Immutable runtime state for `evaluateTalkDetector`. */
export interface TalkDetectorState {
  readonly phase: TalkDetectorPhase;
  readonly phaseStartedMonoMs: number;
  readonly bedGainLinear: number;
  readonly isDucked: boolean;
  readonly config: TalkDetectorConfig;
}

/**
 * Default hysteresis timings and thresholds. UNVALIDATED starting values:
 * they have not been measured against real microphones or rooms, so a station
 * must be able to change them, and they must be checked in the Live Studio
 * phase. Levels are the host's mic level in dBFS.
 */
export const DEFAULT_TALK_DETECTOR_CONFIG: TalkDetectorConfig = {
  openThresholdDb: -32,
  closeThresholdDb: -42,
  attackMs: 60,
  holdMs: 500,
  releaseMs: 450,
  duckGainLinear: 0.25,
};

/** Input configuration for `computeVoiceLevellerParams`. */
export interface VoiceLevellerConfig {
  readonly targetLufs?: number;
  readonly estimatedInputRmsDb?: number;
  readonly maxMakeupGainDb?: number;
  readonly ceilingDb?: number;
  /** Compressor knee width in dB (default 12). */
  readonly kneeDb?: number;
  /** Compressor ratio (default 4). */
  readonly ratio?: number;
  /** Compressor attack in seconds (default 0.005). */
  readonly attackSec?: number;
  /** Compressor release in seconds (default 0.18). */
  readonly releaseSec?: number;
}

/** Starting compressor shape for the voice leveller. UNVALIDATED, see {@link computeVoiceLevellerParams}. */
export const DEFAULT_VOICE_LEVELLER_SHAPE = {
  kneeDb: 12,
  ratio: 4,
  attackSec: 0.005,
  releaseSec: 0.18,
} as const;

/** WebAudio `DynamicsCompressorNode` + makeup/limiter parameters for mic leveling. */
export interface VoiceLevellerParams {
  readonly thresholdDb: number;
  readonly kneeDb: number;
  readonly ratio: number;
  readonly attackSec: number;
  readonly releaseSec: number;
  readonly makeupGainDb: number;
  readonly makeupGainLinear: number;
  readonly limiterThresholdDb: number;
}

function assertFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

/**
 * Creates the initial `TalkDetectorState` with validated hysteresis thresholds.
 * Throws `RangeError` if `closeThresholdDb > openThresholdDb` or timings are invalid.
 */
export function createTalkDetectorState(
  configOverrides: Partial<TalkDetectorConfig> = {},
): TalkDetectorState {
  const config: TalkDetectorConfig = { ...DEFAULT_TALK_DETECTOR_CONFIG, ...configOverrides };
  assertFinite(config.openThresholdDb, "openThresholdDb");
  assertFinite(config.closeThresholdDb, "closeThresholdDb");
  if (config.closeThresholdDb > config.openThresholdDb) {
    throw new RangeError("closeThresholdDb must be <= openThresholdDb");
  }
  if (
    toSafeIntegerMs(config.attackMs, "attackMs") < 0 ||
    toSafeIntegerMs(config.holdMs, "holdMs") < 0 ||
    toSafeIntegerMs(config.releaseMs, "releaseMs") < 0
  ) {
    throw new RangeError("TalkDetector timings must be non-negative");
  }
  const duck = assertFinite(config.duckGainLinear, "duckGainLinear");
  if (duck < 0 || duck > 1) {
    throw new RangeError("duckGainLinear must be within [0, 1]");
  }
  return {
    phase: "idle",
    phaseStartedMonoMs: 0,
    bedGainLinear: 1,
    isDucked: false,
    config,
  };
}

function stepTalkIdle(
  state: TalkDetectorState,
  levelDb: number,
  monoMs: number,
): TalkDetectorState {
  const { config } = state;
  if (levelDb < config.openThresholdDb) {
    return state;
  }
  return config.attackMs === 0
    ? { ...state, phase: "talking", phaseStartedMonoMs: monoMs, bedGainLinear: config.duckGainLinear, isDucked: true }
    : { ...state, phase: "attack", phaseStartedMonoMs: monoMs, bedGainLinear: 1, isDucked: false };
}

function stepTalkAttack(
  state: TalkDetectorState,
  levelDb: number,
  monoMs: number,
): TalkDetectorState {
  const { config } = state;
  if (levelDb < config.closeThresholdDb) {
    return { ...state, phase: "idle", phaseStartedMonoMs: monoMs, bedGainLinear: 1, isDucked: false };
  }
  const elapsed = monoMs - state.phaseStartedMonoMs;
  if (elapsed >= config.attackMs) {
    return {
      ...state,
      phase: "talking",
      phaseStartedMonoMs: monoMs,
      bedGainLinear: config.duckGainLinear,
      isDucked: true,
    };
  }
  const progress = config.attackMs > 0 ? Math.max(0, elapsed / config.attackMs) : 1;
  return {
    ...state,
    bedGainLinear: 1 - (1 - config.duckGainLinear) * progress,
    isDucked: false,
  };
}

function stepTalkTalking(
  state: TalkDetectorState,
  levelDb: number,
  monoMs: number,
): TalkDetectorState {
  const { config } = state;
  if (levelDb >= config.closeThresholdDb) {
    return state;
  }
  if (config.holdMs > 0) {
    return { ...state, phase: "hold", phaseStartedMonoMs: monoMs, bedGainLinear: config.duckGainLinear, isDucked: true };
  }
  return config.releaseMs > 0
    ? { ...state, phase: "release", phaseStartedMonoMs: monoMs, bedGainLinear: config.duckGainLinear, isDucked: true }
    : { ...state, phase: "idle", phaseStartedMonoMs: monoMs, bedGainLinear: 1, isDucked: false };
}

function stepTalkHoldOrRelease(
  state: TalkDetectorState,
  levelDb: number,
  monoMs: number,
): TalkDetectorState {
  const { config } = state;
  if (levelDb >= config.openThresholdDb) {
    return {
      ...state,
      phase: "talking",
      phaseStartedMonoMs: monoMs,
      bedGainLinear: config.duckGainLinear,
      isDucked: true,
    };
  }
  const elapsed = monoMs - state.phaseStartedMonoMs;
  if (state.phase === "hold") {
    if (elapsed < config.holdMs) {
      return state;
    }
    if (config.releaseMs === 0) {
      return { ...state, phase: "idle", phaseStartedMonoMs: monoMs, bedGainLinear: 1, isDucked: false };
    }
    return { ...state, phase: "release", phaseStartedMonoMs: monoMs, bedGainLinear: config.duckGainLinear, isDucked: true };
  }
  if (elapsed >= config.releaseMs) {
    return { ...state, phase: "idle", phaseStartedMonoMs: monoMs, bedGainLinear: 1, isDucked: false };
  }
  const progress = config.releaseMs > 0 ? Math.max(0, elapsed / config.releaseMs) : 1;
  return {
    ...state,
    bedGainLinear: config.duckGainLinear + (1 - config.duckGainLinear) * progress,
    isDucked: true,
  };
}

/**
 * Advances the Voice-over-AutoDJ `TalkDetector` state machine for an input
 * microphone level in dBFS at monotonic timestamp `nowMonoMs` (integer ms).
 *
 * Guarantees smooth attack/hold/release ducking without pumping across brief pauses.
 * Throws `RangeError` if `nowMonoMs < 0` or `inputLevelDb` is `NaN`/`+Infinity`.
 */
export function evaluateTalkDetector(
  state: TalkDetectorState,
  inputLevelDb: number,
  nowMonoMs: number,
): TalkDetectorState {
  const monoMs = toSafeIntegerMs(nowMonoMs, "nowMonoMs");
  if (monoMs < 0) {
    throw new RangeError("nowMonoMs must be non-negative");
  }
  if (Number.isNaN(inputLevelDb) || inputLevelDb === Number.POSITIVE_INFINITY) {
    throw new RangeError("inputLevelDb must not be NaN or +Infinity");
  }
  const levelDb = inputLevelDb === Number.NEGATIVE_INFINITY ? -120 : inputLevelDb;

  switch (state.phase) {
    case "idle":
      return stepTalkIdle(state, levelDb, monoMs);
    case "attack":
      return stepTalkAttack(state, levelDb, monoMs);
    case "talking":
      return stepTalkTalking(state, levelDb, monoMs);
    case "hold":
    case "release":
      return stepTalkHoldOrRelease(state, levelDb, monoMs);
  }
}

/**
 * Computes WebAudio compressor + makeup gain parameters for automatic
 * microphone voice leveling before the broadcast mix bus.
 *
 * All numbers here (target, ratio, knee, attack, release, limits) are
 * UNVALIDATED starting values. `targetLufs` is compared with an RMS estimate,
 * so the makeup gain is an approximation, not a loudness measurement.
 */
export function computeVoiceLevellerParams(
  config: VoiceLevellerConfig = {},
): VoiceLevellerParams {
  const targetLufs = assertFinite(config.targetLufs ?? -14, "targetLufs");
  const estimatedInputRmsDb = assertFinite(config.estimatedInputRmsDb ?? -24, "estimatedInputRmsDb");
  const maxMakeupGainDb = Math.max(0, assertFinite(config.maxMakeupGainDb ?? 12, "maxMakeupGainDb"));
  const ceilingDb = assertFinite(config.ceilingDb ?? -1.0, "ceilingDb");

  const thresholdDb = Math.max(-36, Math.min(-12, estimatedInputRmsDb));
  const rawMakeupDb = targetLufs - estimatedInputRmsDb;
  const makeupGainDb = Math.max(0, Math.min(maxMakeupGainDb, rawMakeupDb));

  return {
    thresholdDb,
    kneeDb: assertFinite(config.kneeDb ?? DEFAULT_VOICE_LEVELLER_SHAPE.kneeDb, "kneeDb"),
    ratio: assertFinite(config.ratio ?? DEFAULT_VOICE_LEVELLER_SHAPE.ratio, "ratio"),
    attackSec: assertFinite(config.attackSec ?? DEFAULT_VOICE_LEVELLER_SHAPE.attackSec, "attackSec"),
    releaseSec: assertFinite(config.releaseSec ?? DEFAULT_VOICE_LEVELLER_SHAPE.releaseSec, "releaseSec"),
    makeupGainDb,
    makeupGainLinear: gainDbToLinear(makeupGainDb),
    limiterThresholdDb: ceilingDb,
  };
}
