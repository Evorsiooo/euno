/**
 * Gradual 4-tier adaptive device capability ladder with hysteresis,
 * asymmetric cooldowns, and safe-boundary deferral mid-crossfade.
 *
 * Uses monotonic elapsed timestamps (integer ms) so wall-clock jumps never
 * distort step-down or step-up cooldown windows.
 */
import { toSafeIntegerMs } from "../clock/serverClock";
import {
  DEFAULT_TIER_LADDER_CONFIG,
  DEVICE_TIER_ORDER,
  getTierCapabilities,
  type DeviceHealthSample,
  type DeviceTier,
  type DeviceTierLadderState,
  type TierCapabilities,
  type TierCrossfadeMode,
  type TierLadderConfig,
  type TierManualOverride,
} from "./types";

export {
  DEFAULT_TIER_LADDER_CONFIG,
  DEVICE_TIER_ORDER,
  getTierCapabilities,
  type DeviceHealthSample,
  type DeviceTier,
  type DeviceTierLadderState,
  type TierCapabilities,
  type TierCrossfadeMode,
  type TierLadderConfig,
  type TierManualOverride,
};

function tierRank(tier: DeviceTier): number {
  return DEVICE_TIER_ORDER.indexOf(tier);
}

function audioPipelineEquals(a: DeviceTier, b: DeviceTier): boolean {
  const capA = getTierCapabilities(a);
  const capB = getTierCapabilities(b);
  return (
    capA.allowTempoMatch === capB.allowTempoMatch &&
    capA.allowFullPcmDecode === capB.allowFullPcmDecode &&
    capA.allowLiveEqFx === capB.allowLiveEqFx &&
    capA.crossfadeMode === capB.crossfadeMode
  );
}

function assertValidSample(sample: DeviceHealthSample): void {
  if (!Number.isFinite(sample.frameDropRatio) || sample.frameDropRatio < 0) {
    throw new RangeError("frameDropRatio must be a non-negative finite number");
  }
  if (!Number.isFinite(sample.audioGlitchCount) || sample.audioGlitchCount < 0) {
    throw new RangeError("audioGlitchCount must be a non-negative finite number");
  }
  if (!Number.isFinite(sample.eventLoopLagMs) || sample.eventLoopLagMs < 0) {
    throw new RangeError("eventLoopLagMs must be a non-negative finite number");
  }
}

/**
 * Creates the initial `DeviceTierLadderState` respecting the manual override.
 * `"lite"` starts at `"lightweight_crossfade"`; `"auto"` and `"full"` start at `"full"`.
 */
export function createTierLadderState(
  manualOverride: TierManualOverride = "auto",
  configOverrides: Partial<TierLadderConfig> = {},
): DeviceTierLadderState {
  const initialTier: DeviceTier =
    manualOverride === "lite" ? "lightweight_crossfade" : "full";
  return {
    audioTier: initialTier,
    visualTier: initialTier,
    pendingAudioTier: null,
    manualOverride,
    lastStepDownMonoMs: null,
    lastStepUpMonoMs: null,
    consecutivePressureSamples: 0,
    consecutiveHealthySamples: 0,
    config: { ...DEFAULT_TIER_LADDER_CONFIG, ...configOverrides },
  };
}

/**
 * Sound that breaks off on a device that keeps up with its screen and timers is the network, which a lighter mix does
 * not help. It counts as strain only when the device also shows some.
 */
function isSamplePressured(sample: DeviceHealthSample, config: TierLadderConfig): boolean {
  if (sample.frameDropRatio >= config.pressureFrameDropRatio || sample.eventLoopLagMs >= config.pressureEventLoopLagMs) {
    return true;
  }
  const strained = sample.frameDropRatio > config.healthyFrameDropRatio || sample.eventLoopLagMs > config.healthyEventLoopLagMs;
  return strained && sample.audioGlitchCount >= config.pressureAudioGlitchCount;
}

function isSampleHealthy(sample: DeviceHealthSample, config: TierLadderConfig): boolean {
  return (
    sample.frameDropRatio <= config.healthyFrameDropRatio &&
    sample.audioGlitchCount <= config.healthyAudioGlitchCount &&
    sample.eventLoopLagMs <= config.healthyEventLoopLagMs
  );
}

function applyTierTransition(
  state: DeviceTierLadderState,
  targetTier: DeviceTier,
  isTransitionActive: boolean,
): Pick<DeviceTierLadderState, "audioTier" | "visualTier" | "pendingAudioTier"> {
  const isAudioDowngrade =
    tierRank(targetTier) > tierRank(state.audioTier) &&
    !audioPipelineEquals(targetTier, state.audioTier);

  if (isTransitionActive && isAudioDowngrade) {
    return {
      audioTier: state.audioTier,
      visualTier: targetTier,
      pendingAudioTier: targetTier,
    };
  }
  return {
    audioTier: targetTier,
    visualTier: targetTier,
    pendingAudioTier: null,
  };
}

function flushPendingIfSafe(
  state: DeviceTierLadderState,
  isTransitionActive: boolean,
): DeviceTierLadderState {
  if (isTransitionActive || state.pendingAudioTier === null) {
    return state;
  }
  return {
    ...state,
    audioTier: state.pendingAudioTier,
    visualTier: state.pendingAudioTier,
    pendingAudioTier: null,
  };
}

function cooldownElapsed(
  lastMonoMs: number | null,
  nowMonoMs: number,
  cooldownMs: number,
): boolean {
  return lastMonoMs === null || nowMonoMs - lastMonoMs >= cooldownMs;
}

function resolveOverrideTransition(
  state: DeviceTierLadderState,
  isTransitionActive: boolean,
): DeviceTierLadderState | null {
  if (state.manualOverride === "full") {
    return {
      ...state,
      ...applyTierTransition(state, "full", isTransitionActive),
      consecutivePressureSamples: 0,
      consecutiveHealthySamples: 0,
    };
  }
  if (
    state.manualOverride === "lite" &&
    tierRank(state.visualTier) < tierRank("lightweight_crossfade")
  ) {
    return {
      ...state,
      ...applyTierTransition(state, "lightweight_crossfade", isTransitionActive),
      consecutivePressureSamples: 0,
      consecutiveHealthySamples: 0,
    };
  }
  return null;
}

function tryStepDown(
  state: DeviceTierLadderState,
  nowMonoMs: number,
  isTransitionActive: boolean,
): DeviceTierLadderState {
  const nextPressure = state.consecutivePressureSamples + 1;
  const currentRank = tierRank(state.visualTier);
  const canStep =
    currentRank < DEVICE_TIER_ORDER.length - 1 &&
    nextPressure >= state.config.stepDownSampleCount &&
    cooldownElapsed(state.lastStepDownMonoMs, nowMonoMs, state.config.stepDownCooldownMs);

  if (!canStep) {
    return {
      ...state,
      consecutivePressureSamples: nextPressure,
      consecutiveHealthySamples: 0,
    };
  }

  const nextTier = DEVICE_TIER_ORDER[currentRank + 1] ?? "minimal";
  return {
    ...state,
    ...applyTierTransition(state, nextTier, isTransitionActive),
    lastStepDownMonoMs: nowMonoMs,
    consecutivePressureSamples: 0,
    consecutiveHealthySamples: 0,
  };
}

function tryStepUp(
  state: DeviceTierLadderState,
  nowMonoMs: number,
  isTransitionActive: boolean,
): DeviceTierLadderState {
  const minRank = state.manualOverride === "lite" ? tierRank("lightweight_crossfade") : 0;
  const nextHealthy = state.consecutiveHealthySamples + 1;
  const currentRank = tierRank(state.visualTier);
  const cooldownsOk =
    cooldownElapsed(state.lastStepUpMonoMs, nowMonoMs, state.config.stepUpCooldownMs) &&
    cooldownElapsed(state.lastStepDownMonoMs, nowMonoMs, state.config.stepUpCooldownMs);

  if (currentRank <= minRank || nextHealthy < state.config.stepUpSampleCount || !cooldownsOk) {
    return {
      ...state,
      consecutivePressureSamples: 0,
      consecutiveHealthySamples: nextHealthy,
    };
  }

  const nextTier = DEVICE_TIER_ORDER[currentRank - 1] ?? state.visualTier;
  return {
    ...state,
    ...applyTierTransition(state, nextTier, isTransitionActive),
    lastStepUpMonoMs: nowMonoMs,
    consecutivePressureSamples: 0,
    consecutiveHealthySamples: 0,
  };
}

/**
 * Evaluates a single health sample against the adaptive device tier ladder.
 *
 * Guarantees:
 * - Never executes an audio-pipeline downgrade while `isTransitionActive === true`;
 *   instead records `pendingAudioTier` and applies it as soon as `isTransitionActive` becomes `false`.
 * - Visual trimming (`visualTier`) applies immediately without interrupting audio.
 * - Enforces hysteresis deadbands and cooldown windows to prevent oscillation.
 * Throws `RangeError` if `nowMonoMs` or `sample` metrics are negative or non-finite.
 */
export function evaluateDeviceTierStep(
  state: DeviceTierLadderState,
  sample: DeviceHealthSample,
  nowMonoMs: number,
  isTransitionActive: boolean,
): DeviceTierLadderState {
  const monoMs = toSafeIntegerMs(nowMonoMs, "nowMonoMs");
  if (monoMs < 0) {
    throw new RangeError("nowMonoMs must be non-negative");
  }
  assertValidSample(sample);

  const flushed = flushPendingIfSafe(state, isTransitionActive);
  const overridden = resolveOverrideTransition(flushed, isTransitionActive);
  if (overridden !== null) {
    return overridden;
  }

  if (sample.tabHidden === true) {
    return { ...flushed, consecutivePressureSamples: 0, consecutiveHealthySamples: 0 };
  }

  if (isSamplePressured(sample, flushed.config)) {
    return tryStepDown(flushed, monoMs, isTransitionActive);
  }
  if (isSampleHealthy(sample, flushed.config)) {
    return tryStepUp(flushed, monoMs, isTransitionActive);
  }

  return {
    ...flushed,
    consecutivePressureSamples: 0,
    consecutiveHealthySamples: 0,
  };
}
