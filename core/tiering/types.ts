/**
 * Domain types and capability table for the gradual 4-tier adaptive device
 * capability ladder.
 */

/** Ordered runtime performance tiers from richest to lightest. */
export type DeviceTier =
  | "full"
  | "visual_trim"
  | "lightweight_crossfade"
  | "minimal";

/** User/station preference overriding or constraining automatic tiering. */
export type TierManualOverride = "auto" | "full" | "lite";

/** Crossfade curve mode supported by a tier's audio pipeline. */
export type TierCrossfadeMode = "equal_power" | "linear" | "hard_cut";

/** Feature capabilities granted by a specific `DeviceTier`. */
export interface TierCapabilities {
  /** Whether tempo matching is allowed: the incoming track changes speed, pitch kept (ADR 0001, decision 9). A host without `preservesPitch` reports `false`. */
  readonly allowTempoMatch: boolean;
  /** Whether full-track PCM RAM decoding for waveform/beatgrid servo is allowed. */
  readonly allowFullPcmDecode: boolean;
  /** Whether live client EQ/FX DSP nodes are enabled. */
  readonly allowLiveEqFx: boolean;
  /** Whether high-frequency visual meters and animations are enabled. */
  readonly highFreqMeters: boolean;
  /** Audio crossfade curve mode for transitions. */
  readonly crossfadeMode: TierCrossfadeMode;
}

/** Runtime health sample measured on the client over a monitoring window. */
export interface DeviceHealthSample {
  /** Fraction of animation frames dropped in `[0, 1]`. */
  readonly frameDropRatio: number;
  /** Count of audio glitches / buffer underruns (`>= 0`). */
  readonly audioGlitchCount: number;
  /** Measured event-loop / main-thread lag in milliseconds (`>= 0`). */
  readonly eventLoopLagMs: number;
  /**
   * True when the tab was hidden or throttled during the window. Hidden pages
   * report frame drops and lag that say nothing about the device, so such a
   * sample is ignored and the ladder neither steps down nor up.
   */
  readonly tabHidden?: boolean;
}

/** Hysteresis thresholds and cooldown windows (all times in integer ms). */
export interface TierLadderConfig {
  readonly stepDownCooldownMs: number;
  readonly stepUpCooldownMs: number;
  readonly stepDownSampleCount: number;
  readonly stepUpSampleCount: number;
  readonly pressureFrameDropRatio: number;
  readonly healthyFrameDropRatio: number;
  readonly pressureAudioGlitchCount: number;
  readonly healthyAudioGlitchCount: number;
  readonly pressureEventLoopLagMs: number;
  readonly healthyEventLoopLagMs: number;
}

/** Immutable state snapshot for the adaptive device tier state machine. */
export interface DeviceTierLadderState {
  /** Active audio-pipeline tier (never degraded mid-crossfade). */
  readonly audioTier: DeviceTier;
  /** Active visual/UI tier (updates immediately, even mid-crossfade). */
  readonly visualTier: DeviceTier;
  /** Deferred audio tier waiting for `isTransitionActive === false`. */
  readonly pendingAudioTier: DeviceTier | null;
  /** Manual override setting (`"auto" | "full" | "lite"`). */
  readonly manualOverride: TierManualOverride;
  /** Monotonic timestamp of the last downward step (`null` if never). */
  readonly lastStepDownMonoMs: number | null;
  /** Monotonic timestamp of the last upward step (`null` if never). */
  readonly lastStepUpMonoMs: number | null;
  /** Consecutive samples exceeding step-down pressure thresholds. */
  readonly consecutivePressureSamples: number;
  /** Consecutive samples meeting step-up healthy thresholds. */
  readonly consecutiveHealthySamples: number;
  /** Resolved hysteresis and cooldown configuration. */
  readonly config: TierLadderConfig;
}

/** Ordered tier list from highest quality (index 0) to minimal (index 3). */
export const DEVICE_TIER_ORDER: readonly DeviceTier[] = [
  "full",
  "visual_trim",
  "lightweight_crossfade",
  "minimal",
];

/** Default conservative hysteresis and cooldown settings (in ms / counts). */
export const DEFAULT_TIER_LADDER_CONFIG: TierLadderConfig = {
  stepDownCooldownMs: 15_000,
  stepUpCooldownMs: 60_000,
  stepDownSampleCount: 3,
  stepUpSampleCount: 5,
  pressureFrameDropRatio: 0.25,
  healthyFrameDropRatio: 0.05,
  pressureAudioGlitchCount: 1,
  healthyAudioGlitchCount: 0,
  pressureEventLoopLagMs: 80,
  healthyEventLoopLagMs: 25,
};

const TIER_CAPABILITIES: Record<DeviceTier, TierCapabilities> = {
  full: {
    allowTempoMatch: true,
    allowFullPcmDecode: true,
    allowLiveEqFx: true,
    highFreqMeters: true,
    crossfadeMode: "equal_power",
  },
  visual_trim: {
    allowTempoMatch: true,
    allowFullPcmDecode: true,
    allowLiveEqFx: true,
    highFreqMeters: false,
    crossfadeMode: "equal_power",
  },
  lightweight_crossfade: {
    allowTempoMatch: false,
    allowFullPcmDecode: false,
    allowLiveEqFx: false,
    highFreqMeters: false,
    crossfadeMode: "linear",
  },
  minimal: {
    allowTempoMatch: false,
    allowFullPcmDecode: false,
    allowLiveEqFx: false,
    highFreqMeters: false,
    crossfadeMode: "hard_cut",
  },
};

/** Returns the static runtime capability flags for the given `DeviceTier`. */
export function getTierCapabilities(tier: DeviceTier): TierCapabilities {
  return TIER_CAPABILITIES[tier];
}
