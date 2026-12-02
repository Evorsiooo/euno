import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  computeLoudnessAdjustment,
  computeLoudnessGainLinear,
  computeVirtualOnAirCursor,
  createTierLadderState,
  evaluateDeviceTierStep,
  gainDbToLinear,
  getTierCapabilities,
  lufsToGainDb,
  planAutomixTransition,
  type DeviceHealthSample,
  type PreparedTrackCueMeta,
} from "../../core";

function makeCueMeta(overrides: Partial<PreparedTrackCueMeta> = {}): PreparedTrackCueMeta {
  return {
    trackId: "tr-1",
    durationMs: 120_000,
    bpm: 124,
    beatOffsetMs: 0,
    cueInMs: 1_000,
    cueOutMs: 118_000,
    introEndMs: 10_000,
    outroStartMs: 108_000,
    integratedLufs: -14,
    truePeakDb: -1.5,
    allowLoopMix: false,
    isJingle: false,
    ...overrides,
  };
}

const HEALTHY: DeviceHealthSample = { frameDropRatio: 0.01, audioGlitchCount: 0, eventLoopLagMs: 10 };
const PRESSURED: DeviceHealthSample = { frameDropRatio: 0.35, audioGlitchCount: 0, eventLoopLagMs: 10 };

describe("core/automix/loudness", () => {
  it("computes LUFS-to-dB, linear gains, boost/cut clamps, and true-peak headroom limits", () => {
    expect(() => lufsToGainDb(Number.NaN)).toThrow("integratedLufs must be a finite");
    expect(() => lufsToGainDb(-14, Number.NaN)).toThrow("targetLufs must be a finite");
    expect(() => gainDbToLinear(Number.POSITIVE_INFINITY)).toThrow("gainDb must be a finite");
    expect(() => computeLoudnessAdjustment({ integratedLufs: -14, targetLufs: Number.NaN })).toThrow("targetLufs must be a finite");
    expect(() => computeLoudnessAdjustment({ integratedLufs: -14, maxBoostDb: -1 })).toThrow("maxBoostDb must be non-negative");
    expect(() => computeLoudnessAdjustment({ integratedLufs: -14, maxCutDb: -1 })).toThrow("maxCutDb must be non-negative");
    expect(() => computeLoudnessAdjustment({ integratedLufs: -14, maxTruePeakDb: Number.NaN })).toThrow("maxTruePeakDb must be a finite");
    expect(() => computeLoudnessAdjustment({ integratedLufs: -14, truePeakDb: Number.NaN })).toThrow("truePeakDb must be a finite");

    expect(lufsToGainDb(-18, -14)).toBe(4);
    expect(gainDbToLinear(0)).toBe(1);
    expect(gainDbToLinear(-20)).toBeCloseTo(0.1, 12);

    const boosted = computeLoudnessAdjustment({ integratedLufs: -35, maxBoostDb: 0 });
    expect(boosted.gainDb).toBe(0);
    expect(boosted.gainLinear).toBe(1);
    expect(boosted.limitedByTruePeak).toBe(false);
    expect(computeLoudnessGainLinear({ integratedLufs: 15 })).toBeCloseTo(gainDbToLinear(-24), 12);

    // Exact headroom boundary: clampedLoudnessDb === headroomDb => limitedByTruePeak is false.
    const exactHeadroom = computeLoudnessAdjustment({ integratedLufs: -16, truePeakDb: -3, maxTruePeakDb: -1 });
    expect(exactHeadroom.limitedByTruePeak).toBe(false);
    expect(exactHeadroom.gainDb).toBe(2);

    const peakLimited = computeLoudnessAdjustment({ integratedLufs: -22, truePeakDb: -3, maxTruePeakDb: -1 });
    expect(peakLimited.limitedByTruePeak).toBe(true);
    expect(peakLimited.gainDb).toBe(2);
    expect(peakLimited.gainLinear).toBeCloseTo(Math.pow(10, 2 / 20), 12);

    const hotNull = computeLoudnessAdjustment({ integratedLufs: null, truePeakDb: 0.5 });
    expect(hotNull.limitedByTruePeak).toBe(true);
    expect(hotNull.gainDb).toBe(-1.5);

    const nullBoth = computeLoudnessAdjustment({ integratedLufs: null, truePeakDb: null });
    expect(nullBoth).toEqual({ gainDb: 0, gainLinear: 1, limitedByTruePeak: false });
  });
});

describe("core/automix/transitionPlanner", () => {
  it("plans cue-aligned crossfades, loopMix, octave folding, null cues, and error paths", () => {
    const fullCaps = getTierCapabilities("full");
    const minCaps = getTierCapabilities("minimal");
    const out = makeCueMeta({ trackId: "out", bpm: 128, cueInMs: 0, outroStartMs: 112_000, cueOutMs: 118_000 });
    const inc = makeCueMeta({ trackId: "in", bpm: 60, cueInMs: 1_000, introEndMs: 9_000 });

    const plan = planAutomixTransition({
      outgoing: out,
      incoming: inc,
      tierCapabilities: fullCaps,
      defaultCrossfadeMs: 4_000,
      targetLufs: -16,
    });
    expect(plan.crossfadeMs).toBe(4_000);
    expect(plan.outgoingFadeStartMs).toBe(114_000);
    expect(plan.beatPhaseOffsetMs).toBe(100);
    expect(plan.incomingCueInMs).toBe(1_100);
    expect(plan.incomingFadeEndMs).toBe(5_100);
    expect(plan.curve).toBe("equal_power");
    expect(plan.isBeatmatched).toBe(true);
    expect(plan.incomingTempoRatio).toBeCloseTo(128 / 120, 6);
    expect(plan.outgoingGainLinear).toBeCloseTo(gainDbToLinear(-2), 12);

    // LoopMix ignores outroStartMs/introEndMs limits and uses full [cueInMs..cueOutMs] / [cueInMs..durationMs].
    const loopPlan = planAutomixTransition({
      outgoing: makeCueMeta({ durationMs: 20_000, cueInMs: 2_000, cueOutMs: 18_000, outroStartMs: 17_500, allowLoopMix: true }),
      incoming: makeCueMeta({ durationMs: 20_000, cueInMs: 1_000, introEndMs: 1_500, allowLoopMix: true }),
      tierCapabilities: fullCaps,
      defaultCrossfadeMs: 10_000,
    });
    expect(loopPlan.crossfadeMs).toBe(10_000);

    // Null cueInMs/cueOutMs/outroStartMs/introEndMs fall back to full track duration bounds.
    const nullCuePlan = planAutomixTransition({
      outgoing: makeCueMeta({ durationMs: 20_000, cueInMs: null, cueOutMs: null, outroStartMs: null, bpm: null }),
      incoming: makeCueMeta({ durationMs: 15_000, cueInMs: null, cueOutMs: null, introEndMs: null, bpm: 0 }),
      tierCapabilities: fullCaps,
      defaultCrossfadeMs: 4_000,
    });
    expect(nullCuePlan.outgoingCueOutMs).toBe(20_000);
    expect(nullCuePlan.incomingCueInMs).toBe(0);
    expect(nullCuePlan.crossfadeMs).toBe(4_000);
    expect(nullCuePlan.isBeatmatched).toBe(false);
    expect(nullCuePlan.incomingTempoRatio).toBe(1);

    // Window clamped by shorter of outWindowMs and inWindowMs; 2x incoming BPM folds down by 0.5.
    const asymmetric = planAutomixTransition({
      outgoing: makeCueMeta({ durationMs: 20_000, cueInMs: 0, cueOutMs: 20_000, outroStartMs: 12_000, bpm: 120 }),
      incoming: makeCueMeta({ durationMs: 20_000, cueInMs: 1_000, introEndMs: 3_000, bpm: 240 }),
      tierCapabilities: fullCaps,
      defaultCrossfadeMs: 5_000,
    });
    expect(asymmetric.crossfadeMs).toBe(2_000);
    expect(asymmetric.incomingTempoRatio).toBe(1);

    const clamped = planAutomixTransition({
      outgoing: makeCueMeta({ bpm: 140 }),
      incoming: makeCueMeta({ bpm: 100 }),
      tierCapabilities: fullCaps,
    });
    // 140 BPM into 100 BPM is far outside the safe range: not beatmatched.
    expect(clamped.incomingTempoRatio).toBe(1);
    expect(clamped.isBeatmatched).toBe(false);

    const inRange = planAutomixTransition({
      outgoing: makeCueMeta({ bpm: 120 }),
      incoming: makeCueMeta({ bpm: 125 }),
      tierCapabilities: fullCaps,
    });
    expect(inRange.isBeatmatched).toBe(true);
    expect(inRange.incomingTempoRatio).toBeCloseTo(0.96, 5);

    const minPlan = planAutomixTransition({ outgoing: out, incoming: inc, tierCapabilities: minCaps, minimalMaxCrossfadeMs: 0 });
    expect(minPlan.crossfadeMs).toBe(0);
    expect(minPlan.curve).toBe("hard_cut");
    expect(minPlan.isBeatmatched).toBe(false);

    const jinglePlan = planAutomixTransition({ outgoing: out, incoming: makeCueMeta({ isJingle: true }), tierCapabilities: fullCaps });
    expect(jinglePlan.crossfadeMs).toBe(0);
    expect(jinglePlan.curve).toBe("hard_cut");
    expect(jinglePlan.isBeatmatched).toBe(false);

    expect(() => planAutomixTransition({ outgoing: makeCueMeta({ durationMs: 0 }), incoming: inc, tierCapabilities: fullCaps })).toThrow("Track durationMs must be > 0");
    expect(() => planAutomixTransition({ outgoing: out, incoming: makeCueMeta({ durationMs: 0 }), tierCapabilities: fullCaps })).toThrow("Track durationMs must be > 0");
    expect(() => planAutomixTransition({ outgoing: makeCueMeta({ durationMs: Number.NaN }), incoming: inc, tierCapabilities: fullCaps })).toThrow("outgoing.durationMs must be a finite");
    expect(() => planAutomixTransition({ outgoing: out, incoming: makeCueMeta({ durationMs: Number.NaN }), tierCapabilities: fullCaps })).toThrow("incoming.durationMs must be a finite");
    expect(() => planAutomixTransition({ outgoing: out, incoming: inc, tierCapabilities: fullCaps, defaultCrossfadeMs: -1 })).toThrow("Crossfade durations must be non-negative");
    expect(() => planAutomixTransition({ outgoing: out, incoming: inc, tierCapabilities: fullCaps, minimalMaxCrossfadeMs: -1 })).toThrow("Crossfade durations must be non-negative");
    expect(() => planAutomixTransition({ outgoing: out, incoming: inc, tierCapabilities: fullCaps, defaultCrossfadeMs: Number.NaN })).toThrow("defaultCrossfadeMs must be a finite");
    expect(() => planAutomixTransition({ outgoing: out, incoming: inc, tierCapabilities: fullCaps, minimalMaxCrossfadeMs: Number.NaN })).toThrow("minimalMaxCrossfadeMs must be a finite");
  });

  it("aligns incomingCueInMs and beatPhaseOffsetMs across differing beatOffsetMs within safe forward bounds", () => {
    const fullCaps = getTierCapabilities("full");
    const liteCaps = getTierCapabilities("lightweight_crossfade");
    const out = makeCueMeta({ bpm: 120, beatOffsetMs: 100, cueOutMs: 118_000 });
    const inc = makeCueMeta({ bpm: 120, beatOffsetMs: 350, cueInMs: 1_000, introEndMs: 9_000 });

    const aligned = planAutomixTransition({ outgoing: out, incoming: inc, tierCapabilities: fullCaps, defaultCrossfadeMs: 4_000 });
    expect(aligned.beatPhaseOffsetMs).toBe(250);
    expect(aligned.incomingCueInMs).toBe(1_250);
    expect(aligned.incomingFadeEndMs).toBe(5_250);

    const wrapped = planAutomixTransition({
      outgoing: makeCueMeta({ bpm: 120, beatOffsetMs: 0, cueOutMs: 118_000 }),
      incoming: makeCueMeta({ bpm: 120, beatOffsetMs: 150, cueInMs: 1_000, introEndMs: 9_000 }),
      tierCapabilities: fullCaps,
      defaultCrossfadeMs: 4_000,
    });
    expect(wrapped.beatPhaseOffsetMs).toBe(150);
    expect(wrapped.incomingCueInMs).toBe(1_150);

    // Exact safe forward bound accepts shift=250 (introEndMs 5_250); tighter bound (5_249) falls back to 0.
    const exactBound = planAutomixTransition({
      outgoing: out,
      incoming: makeCueMeta({ bpm: 120, beatOffsetMs: 350, cueInMs: 1_000, introEndMs: 5_250 }),
      tierCapabilities: fullCaps,
      defaultCrossfadeMs: 4_000,
    });
    expect(exactBound.beatPhaseOffsetMs).toBe(250);
    expect(exactBound.incomingCueInMs).toBe(1_250);

    const overBound = planAutomixTransition({
      outgoing: out,
      incoming: makeCueMeta({ bpm: 120, beatOffsetMs: 350, cueInMs: 1_000, introEndMs: 5_249 }),
      tierCapabilities: fullCaps,
      defaultCrossfadeMs: 4_000,
    });
    expect(overBound.beatPhaseOffsetMs).toBe(0);
    expect(overBound.incomingCueInMs).toBe(1_000);

    // Null beatOffsetMs or disabled beatmatching falls back to 0.
    expect(planAutomixTransition({ outgoing: { ...out, beatOffsetMs: null }, incoming: inc, tierCapabilities: fullCaps }).beatPhaseOffsetMs).toBe(0);
    expect(planAutomixTransition({ outgoing: out, incoming: { ...inc, beatOffsetMs: null }, tierCapabilities: fullCaps }).beatPhaseOffsetMs).toBe(0);
    expect(planAutomixTransition({ outgoing: out, incoming: inc, tierCapabilities: liteCaps }).beatPhaseOffsetMs).toBe(0);
    expect(() => planAutomixTransition({ outgoing: { ...out, beatOffsetMs: Number.NaN }, incoming: inc, tierCapabilities: fullCaps })).toThrow("outgoing.beatOffsetMs must be a finite");
  });

  it("satisfies deterministic loop, anchor, boundary, and error invariants in computeVirtualOnAirCursor", () => {
    expect(computeVirtualOnAirCursor([], 1_000)).toBeNull();
    expect(() => computeVirtualOnAirCursor([{ trackId: "t1", durationMs: 0 }], 1_000)).toThrow("Schedule item durationMs must be > 0");
    expect(() => computeVirtualOnAirCursor([{ trackId: "t1", durationMs: Number.NaN }], 1_000)).toThrow("item.durationMs must be a finite");
    expect(() => computeVirtualOnAirCursor([{ trackId: "t1", durationMs: 1_000 }], Number.NaN)).toThrow("nowUtcMs must be a finite");
    expect(() => computeVirtualOnAirCursor([{ trackId: "t1", durationMs: 1_000 }], 1_000, Number.NaN)).toThrow("anchorUtcMs must be a finite");

    const two = [
      { trackId: "t1", durationMs: 10_000, cueInMs: 1_000, cueOutMs: 9_000, overlapMs: 1_000 },
      { trackId: "t2", durationMs: 5_000 },
    ];
    // Item 0 advances by (9000-1000)-1000 = 7000; exact boundary at anchor+7000 enters item 1.
    expect(computeVirtualOnAirCursor(two, 17_000, 10_000)).toEqual({
      itemIndex: 1, trackId: "t2", trackStartUtcMs: 17_000, elapsedMs: 0, remainingMs: 5_000, loopDurationMs: 12_000,
    });
    // Before anchor wraps backwards modularly: delta = -2000 -> posInLoop = 10000 -> item 1 at elapsed 3000.
    const beforeAnchor = computeVirtualOnAirCursor(two, 8_000, 10_000);
    expect(beforeAnchor?.itemIndex).toBe(1);
    expect(beforeAnchor?.elapsedMs).toBe(3_000);

    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            trackId: fc.string({ minLength: 1, maxLength: 6 }),
            durationMs: fc.integer({ min: 5_000, max: 120_000 }),
            cueInMs: fc.integer({ min: 0, max: 1_000 }),
            overlapMs: fc.integer({ min: 0, max: 2_000 }),
          }),
          { minLength: 1, maxLength: 6 },
        ),
        fc.integer({ min: -500_000, max: 2_000_000 }),
        fc.integer({ min: 0, max: 500_000 }),
        (items, nowUtcMs, anchorUtcMs) => {
          const cur = computeVirtualOnAirCursor(items, nowUtcMs, anchorUtcMs);
          expect(cur).not.toBeNull();
          if (cur === null) {
            return;
          }
          const item = items[cur.itemIndex]!;
          expect(cur.elapsedMs).toBeGreaterThanOrEqual(item.cueInMs ?? 0);
          expect(cur.elapsedMs).toBeLessThan(item.durationMs);
          expect(cur.remainingMs).toBe(item.durationMs - cur.elapsedMs);
          expect(nowUtcMs - cur.trackStartUtcMs).toBe(cur.elapsedMs - (item.cueInMs ?? 0));
          const wrapped = computeVirtualOnAirCursor(items, nowUtcMs + cur.loopDurationMs, anchorUtcMs);
          expect(wrapped?.itemIndex).toBe(cur.itemIndex);
          expect(wrapped?.elapsedMs).toBe(cur.elapsedMs);
        },
      ),
    );
  });
});

describe("core/tiering/deviceTierLadder", () => {
  it("exposes exact capabilities for all 4 tiers and validates samples", () => {
    expect(getTierCapabilities("full")).toEqual({
      allowBeatmatchTimeStretch: true, allowFullPcmDecode: true, allowLiveEqFx: true, highFreqMeters: true, crossfadeMode: "equal_power",
    });
    expect(getTierCapabilities("visual_trim")).toEqual({
      allowBeatmatchTimeStretch: true, allowFullPcmDecode: true, allowLiveEqFx: true, highFreqMeters: false, crossfadeMode: "equal_power",
    });
    expect(getTierCapabilities("lightweight_crossfade")).toEqual({
      allowBeatmatchTimeStretch: false, allowFullPcmDecode: false, allowLiveEqFx: false, highFreqMeters: false, crossfadeMode: "linear",
    });
    expect(getTierCapabilities("minimal")).toEqual({
      allowBeatmatchTimeStretch: false, allowFullPcmDecode: false, allowLiveEqFx: false, highFreqMeters: false, crossfadeMode: "hard_cut",
    });

    const init = createTierLadderState();
    expect(() => evaluateDeviceTierStep(init, HEALTHY, -1, false)).toThrow("nowMonoMs must be non-negative");
    expect(() => evaluateDeviceTierStep(init, HEALTHY, Number.NaN, false)).toThrow("nowMonoMs must be a finite");
    expect(() => evaluateDeviceTierStep(init, { ...HEALTHY, frameDropRatio: -0.1 }, 0, false)).toThrow("frameDropRatio must be a non-negative");
    expect(() => evaluateDeviceTierStep(init, { ...HEALTHY, audioGlitchCount: -1 }, 0, false)).toThrow("audioGlitchCount must be a non-negative");
    expect(() => evaluateDeviceTierStep(init, { ...HEALTHY, audioGlitchCount: Number.NaN }, 0, false)).toThrow("audioGlitchCount must be a non-negative");
    expect(() => evaluateDeviceTierStep(init, { ...HEALTHY, eventLoopLagMs: -1 }, 0, false)).toThrow("eventLoopLagMs must be a non-negative");
    expect(() => evaluateDeviceTierStep(init, { ...HEALTHY, eventLoopLagMs: Number.NaN }, 0, false)).toThrow("eventLoopLagMs must be a non-negative");
  });

  it("steps across all 4 tiers with exact pressure/healthy boundaries, cooldowns, deferral, and overrides", () => {
    const cfg = { stepDownSampleCount: 2, stepUpSampleCount: 2, stepDownCooldownMs: 1_000, stepUpCooldownMs: 5_000 };
    let state = createTierLadderState("auto", cfg);

    // Test each pressure trigger at exact boundary (frameDropRatio=0.25, audioGlitchCount=1, eventLoopLagMs=80, lowMemorySignal=true).
    state = evaluateDeviceTierStep(state, { frameDropRatio: 0.25, audioGlitchCount: 0, eventLoopLagMs: 0 }, 100, true);
    state = evaluateDeviceTierStep(state, { frameDropRatio: 0, audioGlitchCount: 1, eventLoopLagMs: 0 }, 200, true);
    // full -> visual_trim keeps same audio pipeline, so audioTier updates immediately even when isTransitionActive=true.
    expect(state.visualTier).toBe("visual_trim");
    expect(state.audioTier).toBe("visual_trim");
    expect(state.pendingAudioTier).toBeNull();

    // Cooldown boundary: at 1_199 (elapsed 999 < 1000) does not step down yet; at 1_200 steps down & defers audio.
    state = evaluateDeviceTierStep(state, { frameDropRatio: 0, audioGlitchCount: 0, eventLoopLagMs: 80 }, 1_199, true);
    expect(state.visualTier).toBe("visual_trim");
    state = evaluateDeviceTierStep(state, { frameDropRatio: 0, audioGlitchCount: 0, eventLoopLagMs: 0, lowMemorySignal: true }, 1_200, true);
    expect(state.visualTier).toBe("lightweight_crossfade");
    expect(state.audioTier).toBe("visual_trim");
    expect(state.pendingAudioTier).toBe("lightweight_crossfade");

    // Flushing pending tier when isTransitionActive=false; exact healthy boundary (0.05, 0, 25, lowMemorySignal=false).
    state = evaluateDeviceTierStep(state, { frameDropRatio: 0.05, audioGlitchCount: 0, eventLoopLagMs: 25, lowMemorySignal: false }, 1_300, false);
    expect(state.audioTier).toBe("lightweight_crossfade");
    expect(state.pendingAudioTier).toBeNull();

    // Step down to minimal and verify clamping at minimal.
    state = evaluateDeviceTierStep(state, PRESSURED, 2_100, false);
    state = evaluateDeviceTierStep(state, PRESSURED, 2_200, false);
    expect(state.audioTier).toBe("minimal");
    state = evaluateDeviceTierStep(evaluateDeviceTierStep(state, PRESSURED, 4_000, false), PRESSURED, 4_100, false);
    expect(state.audioTier).toBe("minimal");

    // Neutral sample resets counters; step-up blocked before 4_100 + 5_000 = 9_100, succeeds at 9_100.
    state = evaluateDeviceTierStep(state, { frameDropRatio: 0.1, audioGlitchCount: 0, eventLoopLagMs: 40 }, 4_200, false);
    expect(state.consecutiveHealthySamples).toBe(0);
    state = evaluateDeviceTierStep(state, HEALTHY, 9_099, false);
    expect(state.audioTier).toBe("minimal");
    state = evaluateDeviceTierStep(state, HEALTHY, 9_100, false);
    expect(state.audioTier).toBe("lightweight_crossfade");
    expect(state.lastStepUpMonoMs).toBe(9_100);

    // Second step-up is blocked by lastStepUpMonoMs cooldown until 9_100 + 5_000 = 14_100.
    state = evaluateDeviceTierStep(state, HEALTHY, 14_099, false);
    expect(state.audioTier).toBe("lightweight_crossfade");
    state = evaluateDeviceTierStep(state, HEALTHY, 14_100, false);
    expect(state.audioTier).toBe("visual_trim");

    // Manual override "lite" when currently above lightweight_crossfade forces immediate/deferred downgrade.
    const forcedLite = evaluateDeviceTierStep({ ...state, manualOverride: "lite" }, HEALTHY, 14_200, true);
    expect(forcedLite.visualTier).toBe("lightweight_crossfade");
    expect(forcedLite.pendingAudioTier).toBe("lightweight_crossfade");

    const liteStart = createTierLadderState("lite", cfg);
    expect(liteStart.audioTier).toBe("lightweight_crossfade");
    const liteStepUp = evaluateDeviceTierStep(evaluateDeviceTierStep(liteStart, HEALTHY, 100_000, false), HEALTHY, 100_100, false);
    expect(liteStepUp.audioTier).toBe("lightweight_crossfade");

    const forcedFull = evaluateDeviceTierStep({ ...forcedLite, manualOverride: "full" }, PRESSURED, 14_300, false);
    expect(forcedFull.audioTier).toBe("full");
    expect(forcedFull.visualTier).toBe("full");
    expect(forcedFull.pendingAudioTier).toBeNull();
  });
});
