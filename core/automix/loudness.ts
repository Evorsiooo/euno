/**
 * Pure EBU R128 loudness leveling and true-peak headroom math.
 *
 * All calculations are deterministic, pure ES2023 math with explicit units
 * (LUFS, dB, dBTP, and linear amplitude ratios) and zero platform globals.
 */

/**
 * Default loudness target in LUFS. UNVALIDATED: -14 is a common streaming-service
 * level, not the EBU R128 broadcast reference (-23 LUFS). Stations set their own.
 */
export const DEFAULT_TARGET_LUFS = -14;

/** Default maximum positive gain boost in dB (UNVALIDATED starting value). */
export const DEFAULT_MAX_BOOST_DB = 12;

/** Default maximum negative gain cut in dB (UNVALIDATED starting value). */
export const DEFAULT_MAX_CUT_DB = 24;

/** Default true-peak ceiling in dBTP to preserve inter-sample headroom. */
export const DEFAULT_MAX_TRUE_PEAK_DB = -1.0;

/** Station limits on loudness leveling. Each one falls back to its `DEFAULT_` value. */
export interface LoudnessLimits {
  readonly maxBoostDb?: number;
  readonly maxCutDb?: number;
  readonly maxTruePeakDb?: number;
}

/** Inputs for computing loudness normalization gain. */
export interface LoudnessGainOptions {
  /** Measured integrated track loudness in LUFS, or `null` if unanalyzed. */
  readonly integratedLufs: number | null;
  /** Measured maximum true peak in dBTP, or `null` if unanalyzed. */
  readonly truePeakDb?: number | null;
  /** Target playback loudness in LUFS. Defaults to `-14` LUFS. */
  readonly targetLufs?: number;
  /** Maximum upward boost in dB (`>= 0`). Defaults to `12` dB. */
  readonly maxBoostDb?: number;
  /** Maximum downward cut in dB (`>= 0`). Defaults to `24` dB. */
  readonly maxCutDb?: number;
  /** Maximum allowed post-gain true peak in dBTP. Defaults to `-1.0` dBTP. */
  readonly maxTruePeakDb?: number;
}

/** Detailed loudness gain computation result. */
export interface LoudnessAdjustmentResult {
  /** Final clamped linear amplitude multiplier (`> 0`). */
  readonly gainLinear: number;
  /** Final clamped gain in dB. */
  readonly gainDb: number;
  /** True when true-peak headroom constrained the gain below desired loudness. */
  readonly limitedByTruePeak: boolean;
}

function assertFiniteNumber(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

function assertNonNegativeFinite(value: number, label: string): number {
  assertFiniteNumber(value, label);
  if (value < 0) {
    throw new RangeError(`${label} must be non-negative`);
  }
  return value;
}

/**
 * Computes raw gain in dB needed to bring `integratedLufs` to `targetLufs`.
 * Throws `RangeError` if either LUFS value is non-finite.
 */
export function lufsToGainDb(
  integratedLufs: number,
  targetLufs = DEFAULT_TARGET_LUFS,
): number {
  const measured = assertFiniteNumber(integratedLufs, "integratedLufs");
  const target = assertFiniteNumber(targetLufs, "targetLufs");
  return target - measured;
}

/**
 * Converts a decibel gain offset into a linear amplitude multiplier (`10^(dB/20)`).
 * Throws `RangeError` if `gainDb` is non-finite.
 */
export function gainDbToLinear(gainDb: number): number {
  const db = assertFiniteNumber(gainDb, "gainDb");
  if (db === 0) {
    return 1;
  }
  return Math.pow(10, db / 20);
}

/**
 * Computes clamped loudness adjustment in dB and linear gain, respecting
 * boost/cut bounds and true-peak clipping headroom (`maxTruePeakDb`).
 *
 * Guarantees: if `integratedLufs` is `null`, loudness gain defaults to `0` dB
 * while still enforcing true-peak attenuation when `truePeakDb > maxTruePeakDb`.
 * Throws `RangeError` on non-finite numeric arguments or negative limits.
 */
export function computeLoudnessAdjustment(
  options: LoudnessGainOptions,
): LoudnessAdjustmentResult {
  const targetLufs = assertFiniteNumber(
    options.targetLufs ?? DEFAULT_TARGET_LUFS,
    "targetLufs",
  );
  const maxBoostDb = assertNonNegativeFinite(
    options.maxBoostDb ?? DEFAULT_MAX_BOOST_DB,
    "maxBoostDb",
  );
  const maxCutDb = assertNonNegativeFinite(
    options.maxCutDb ?? DEFAULT_MAX_CUT_DB,
    "maxCutDb",
  );
  const maxTruePeakDb = assertFiniteNumber(
    options.maxTruePeakDb ?? DEFAULT_MAX_TRUE_PEAK_DB,
    "maxTruePeakDb",
  );

  const rawGainDb =
    options.integratedLufs === null
      ? 0
      : lufsToGainDb(options.integratedLufs, targetLufs);

  const clampedLoudnessDb = Math.max(-maxCutDb, Math.min(maxBoostDb, rawGainDb));

  if (options.truePeakDb === undefined || options.truePeakDb === null) {
    return {
      gainDb: clampedLoudnessDb,
      gainLinear: gainDbToLinear(clampedLoudnessDb),
      limitedByTruePeak: false,
    };
  }

  const measuredPeak = assertFiniteNumber(options.truePeakDb, "truePeakDb");
  const headroomDb = maxTruePeakDb - measuredPeak;
  const limitedByTruePeak = clampedLoudnessDb > headroomDb;
  const finalGainDb = limitedByTruePeak ? headroomDb : clampedLoudnessDb;

  return {
    gainDb: finalGainDb,
    gainLinear: gainDbToLinear(finalGainDb),
    limitedByTruePeak,
  };
}

/**
 * Computes the final linear amplitude multiplier (`> 0`) for playback leveling.
 * Convenience wrapper around `computeLoudnessAdjustment`.
 */
export function computeLoudnessGainLinear(options: LoudnessGainOptions): number {
  return computeLoudnessAdjustment(options).gainLinear;
}
