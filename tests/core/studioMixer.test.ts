import { describe, expect, it } from "vitest";
import {
  computeCrossfaderGains,
  computePflRouting,
  computeThreeBandEqGains,
  computeVoiceLevellerParams,
  createStudioMixerGraphDescriptor,
  createTalkDetectorState,
  evaluateTalkDetector,
  gainDbToLinear,
} from "../../core";

describe("core/studio/mixerGraph — crossfader, EQ, PFL, and graph topology", () => {
  it("computes equal_power, linear, and cut crossfader curves with exact boundaries", () => {
    expect(() => computeCrossfaderGains(Number.NaN, "linear")).toThrow(
      "positionNormalized must be a finite",
    );

    expect(computeCrossfaderGains(-2, "linear")).toEqual({ deckAGain: 1, deckBGain: 0 });
    expect(computeCrossfaderGains(0, "linear")).toEqual({ deckAGain: 0.5, deckBGain: 0.5 });
    expect(computeCrossfaderGains(2, "linear")).toEqual({ deckAGain: 0, deckBGain: 1 });

    const eqCenter = computeCrossfaderGains(0, "equal_power");
    expect(eqCenter.deckAGain).toBeCloseTo(Math.SQRT1_2, 12);
    expect(eqCenter.deckBGain).toBeCloseTo(Math.SQRT1_2, 12);
    expect(eqCenter.deckAGain ** 2 + eqCenter.deckBGain ** 2).toBeCloseTo(1, 12);

    expect(computeCrossfaderGains(0, "cut")).toEqual({ deckAGain: 1, deckBGain: 1 });
    expect(computeCrossfaderGains(0.9, "cut")).toEqual({ deckAGain: 1, deckBGain: 1 });
    expect(computeCrossfaderGains(-0.9, "cut")).toEqual({ deckAGain: 1, deckBGain: 1 });
    const cutRight = computeCrossfaderGains(0.95, "cut");
    expect(cutRight.deckAGain).toBeCloseTo(0.5, 10);
    expect(cutRight.deckBGain).toBe(1);
    const cutLeft = computeCrossfaderGains(-0.95, "cut");
    expect(cutLeft.deckAGain).toBe(1);
    expect(cutLeft.deckBGain).toBeCloseTo(0.5, 10);
  });

  it("clamps 3-band EQ gains, isolates cue PFL from master, and builds exact mixer graphs", () => {
    expect(() => computeThreeBandEqGains(0, 0, 0, 5, 0)).toThrow("minDb must be <= maxDb");
    expect(() => computeThreeBandEqGains(0, 0, 0, Number.NaN, 0)).toThrow("minDb must be a finite");
    expect(() => computeThreeBandEqGains(0, 0, 0, 0, Number.NaN)).toThrow("maxDb must be a finite");
    expect(() => computeThreeBandEqGains(Number.NaN, 0, 0)).toThrow("lowDb must be a finite");
    expect(() => computeThreeBandEqGains(0, Number.NaN, 0)).toThrow("midDb must be a finite");
    expect(() => computeThreeBandEqGains(0, 0, Number.NaN)).toThrow("highDb must be a finite");
    expect(computeThreeBandEqGains(10, -10, 0, 0, 0)).toEqual({
      lowDb: 0,
      midDb: 0,
      highDb: 0,
      lowLinear: 1,
      midLinear: 1,
      highLinear: 1,
    });

    const eq = computeThreeBandEqGains(-40, 0, 20);
    expect(eq.lowDb).toBe(-24);
    expect(eq.midDb).toBe(0);
    expect(eq.highDb).toBe(12);
    expect(eq.lowLinear).toBeCloseTo(gainDbToLinear(-24), 12);
    expect(eq.midLinear).toBe(1);
    expect(eq.highLinear).toBeCloseTo(gainDbToLinear(12), 12);

    expect(computePflRouting(false, false)).toEqual({
      deckAToMaster: true,
      deckBToMaster: true,
      deckAToCue: false,
      deckBToCue: false,
      cueToMaster: false,
      cueActive: false,
      cueMonitorMix: { cueGain: 0, masterMonitorGain: 1 },
    });
    expect(computePflRouting(true, false)).toEqual({
      deckAToMaster: true,
      deckBToMaster: true,
      deckAToCue: true,
      deckBToCue: false,
      cueToMaster: false,
      cueActive: true,
      cueMonitorMix: { cueGain: 1, masterMonitorGain: 0 },
    });

    const vo = createStudioMixerGraphDescriptor("voice_over_autodj");
    expect(vo).toEqual({
      mode: "voice_over_autodj",
      nodes: [
        { id: "autodj_bed", kind: "source_bus", bus: "program" },
        { id: "autodj_duck_gain", kind: "gain", bus: "program" },
        { id: "mic_input", kind: "source_bus", bus: "voice" },
        { id: "voice_leveller", kind: "compressor", bus: "voice" },
        { id: "voice_makeup_gain", kind: "gain", bus: "voice" },
        { id: "master_limiter", kind: "compressor", bus: "program" },
        { id: "master_out", kind: "destination_bus", bus: "program" },
      ],
      edges: [
        { from: "autodj_bed", to: "autodj_duck_gain" },
        { from: "autodj_duck_gain", to: "master_limiter" },
        { from: "mic_input", to: "voice_leveller" },
        { from: "voice_leveller", to: "voice_makeup_gain" },
        { from: "voice_makeup_gain", to: "master_limiter" },
        { from: "master_limiter", to: "master_out" },
      ],
    });

    const desk = createStudioMixerGraphDescriptor("dj_desk");
    expect(desk.mode).toBe("dj_desk");
    expect(desk.nodes).toContainEqual({ id: "deck_a_pfl_gain", kind: "gain", bus: "cue" });
    expect(desk.nodes).toContainEqual({ id: "deck_b_pfl_gain", kind: "gain", bus: "cue" });
    expect(desk.nodes).toContainEqual({ id: "cue_out", kind: "destination_bus", bus: "cue" });
    expect(desk.nodes).toContainEqual({ id: "soundboard_bus", kind: "source_bus", bus: "program" });
    expect(desk.nodes).toContainEqual({ id: "deck_a_eq", kind: "biquad_eq", bus: "program" });
    expect(desk.nodes).toContainEqual({ id: "deck_b_eq", kind: "biquad_eq", bus: "program" });
    const nodeMap = new Map(desk.nodes.map((n) => [n.id, n]));
    for (const edge of desk.edges) {
      const fromNode = nodeMap.get(edge.from);
      const toNode = nodeMap.get(edge.to);
      expect(fromNode).toBeDefined();
      expect(toNode).toBeDefined();
      expect(fromNode?.bus === "cue" && toNode?.bus === "program").toBe(false);
    }
  });
});

describe("core/studio/talkDetector — hysteresis & voice leveller", () => {
  it("validates TalkDetector config/inputs and runs full attack/hold/release hysteresis", () => {
    expect(() => createTalkDetectorState({ openThresholdDb: Number.NaN })).toThrow(
      "openThresholdDb must be a finite",
    );
    expect(() => createTalkDetectorState({ closeThresholdDb: Number.NaN })).toThrow(
      "closeThresholdDb must be a finite",
    );
    expect(() =>
      createTalkDetectorState({ openThresholdDb: -40, closeThresholdDb: -30 }),
    ).toThrow("closeThresholdDb must be <= openThresholdDb");
    expect(() => createTalkDetectorState({ attackMs: -1 })).toThrow(
      "TalkDetector timings must be non-negative",
    );
    expect(() => createTalkDetectorState({ holdMs: -1 })).toThrow(
      "TalkDetector timings must be non-negative",
    );
    expect(() => createTalkDetectorState({ releaseMs: -1 })).toThrow(
      "TalkDetector timings must be non-negative",
    );
    expect(() => createTalkDetectorState({ attackMs: Number.NaN })).toThrow("attackMs must be a finite");
    expect(() => createTalkDetectorState({ holdMs: Number.NaN })).toThrow("holdMs must be a finite");
    expect(() => createTalkDetectorState({ releaseMs: Number.NaN })).toThrow("releaseMs must be a finite");
    expect(() => createTalkDetectorState({ duckGainLinear: 1.1 })).toThrow(
      "duckGainLinear must be within [0, 1]",
    );
    expect(() => createTalkDetectorState({ duckGainLinear: -0.1 })).toThrow(
      "duckGainLinear must be within [0, 1]",
    );
    expect(() => createTalkDetectorState({ duckGainLinear: Number.NaN })).toThrow(
      "duckGainLinear must be a finite",
    );

    const equalBounds = createTalkDetectorState({
      openThresholdDb: -30,
      closeThresholdDb: -30,
      duckGainLinear: 0,
    });
    expect(equalBounds.isDucked).toBe(false);
    expect(createTalkDetectorState({ duckGainLinear: 1 }).config.duckGainLinear).toBe(1);

    const init = createTalkDetectorState({
      openThresholdDb: -30,
      closeThresholdDb: -40,
      attackMs: 100,
      holdMs: 300,
      releaseMs: 200,
      duckGainLinear: 0.2,
    });
    expect(() => evaluateTalkDetector(init, Number.NaN, 0)).toThrow(
      "inputLevelDb must not be NaN or +Infinity",
    );
    expect(() => evaluateTalkDetector(init, Number.POSITIVE_INFINITY, 0)).toThrow(
      "inputLevelDb must not be NaN or +Infinity",
    );
    expect(() => evaluateTalkDetector(init, -50, -1)).toThrow("nowMonoMs must be non-negative");
    expect(() => evaluateTalkDetector(init, -50, Number.NaN)).toThrow("nowMonoMs must be a finite");

    let s = evaluateTalkDetector(init, Number.NEGATIVE_INFINITY, 100);
    expect(s.phase).toBe("idle");

    // Exact openThresholdDb boundary enters attack; exact closeThresholdDb stays in attack.
    const attacking = evaluateTalkDetector(s, -30, 200);
    expect(attacking.phase).toBe("attack");
    expect(attacking.isDucked).toBe(false);
    expect(evaluateTalkDetector(attacking, -45, 220)).toMatchObject({ phase: "idle", isDucked: false });

    const midAttack = evaluateTalkDetector(attacking, -40, 250);
    expect(midAttack.phase).toBe("attack");
    expect(midAttack.isDucked).toBe(false);
    expect(midAttack.bedGainLinear).toBeCloseTo(0.6, 10);

    // At elapsed === attackMs (300ms), enters talking & stays talking at exact closeThresholdDb.
    s = evaluateTalkDetector(midAttack, -35, 300);
    expect(s).toMatchObject({ phase: "talking", isDucked: true, bedGainLinear: 0.2 });
    expect(evaluateTalkDetector(s, -40, 350).phase).toBe("talking");

    // Drops below closeThresholdDb -> hold; holds for 300ms, then enters release.
    s = evaluateTalkDetector(s, -45, 400);
    expect(s).toMatchObject({ phase: "hold", isDucked: true });
    expect(evaluateTalkDetector(s, -45, 699).phase).toBe("hold");
    expect(evaluateTalkDetector(s, -28, 500)).toMatchObject({ phase: "talking", isDucked: true });

    s = evaluateTalkDetector(s, -45, 700);
    expect(s).toMatchObject({ phase: "release", isDucked: true, bedGainLinear: 0.2 });
    const midRelease = evaluateTalkDetector(s, -45, 800);
    expect(midRelease.bedGainLinear).toBeCloseTo(0.6, 10);
    expect(midRelease.isDucked).toBe(true);

    expect(evaluateTalkDetector(midRelease, -30, 820)).toMatchObject({ phase: "talking", isDucked: true });
    const done = evaluateTalkDetector(midRelease, -45, 900);
    expect(done).toMatchObject({ phase: "idle", isDucked: false, bedGainLinear: 1 });

    // Zero-hold with non-zero release drops talking -> release; non-zero hold with zero release drops hold -> idle.
    const noHold = createTalkDetectorState({ attackMs: 0, holdMs: 0, releaseMs: 100, duckGainLinear: 0.25 });
    const nhTalk = evaluateTalkDetector(noHold, -20, 10);
    expect(nhTalk).toMatchObject({ phase: "talking", isDucked: true });
    const nhRel = evaluateTalkDetector(nhTalk, -50, 20);
    expect(nhRel).toMatchObject({ phase: "release", isDucked: true, bedGainLinear: 0.25 });

    const noRel = createTalkDetectorState({ attackMs: 0, holdMs: 50, releaseMs: 0, duckGainLinear: 0.25 });
    const nrHold = evaluateTalkDetector(evaluateTalkDetector(noRel, -20, 10), -50, 20);
    expect(nrHold.phase).toBe("hold");
    expect(evaluateTalkDetector(nrHold, -50, 70)).toMatchObject({
      phase: "idle",
      isDucked: false,
      bedGainLinear: 1,
    });

    const zeroCfg = createTalkDetectorState({ attackMs: 0, holdMs: 0, releaseMs: 0, duckGainLinear: 0.3 });
    const zTalk = evaluateTalkDetector(zeroCfg, -20, 10);
    expect(zTalk).toMatchObject({ phase: "talking", isDucked: true });
    expect(evaluateTalkDetector(zTalk, -50, 20)).toMatchObject({
      phase: "idle",
      isDucked: false,
      bedGainLinear: 1,
    });
  });

  it("computes clamped VoiceLeveller compressor and makeup gain parameters", () => {
    expect(() => computeVoiceLevellerParams({ targetLufs: Number.NaN })).toThrow(
      "targetLufs must be a finite",
    );
    expect(() => computeVoiceLevellerParams({ estimatedInputRmsDb: Number.NaN })).toThrow(
      "estimatedInputRmsDb must be a finite",
    );
    expect(() => computeVoiceLevellerParams({ maxMakeupGainDb: Number.NaN })).toThrow(
      "maxMakeupGainDb must be a finite",
    );
    expect(() => computeVoiceLevellerParams({ ceilingDb: Number.NaN })).toThrow(
      "ceilingDb must be a finite",
    );

    const defaults = computeVoiceLevellerParams();
    expect(defaults).toEqual({
      thresholdDb: -24,
      kneeDb: 12,
      ratio: 4,
      attackSec: 0.005,
      releaseSec: 0.18,
      makeupGainDb: 10,
      makeupGainLinear: gainDbToLinear(10),
      limiterThresholdDb: -1,
    });

    const params = computeVoiceLevellerParams({
      targetLufs: -14,
      estimatedInputRmsDb: -40,
      maxMakeupGainDb: 12,
      ceilingDb: -1,
    });
    expect(params.thresholdDb).toBe(-36);
    expect(params.makeupGainDb).toBe(12);
    expect(params.makeupGainLinear).toBeCloseTo(gainDbToLinear(12), 12);
    expect(params.limiterThresholdDb).toBe(-1);

    const loudVoice = computeVoiceLevellerParams({ estimatedInputRmsDb: -8, targetLufs: -14 });
    expect(loudVoice.thresholdDb).toBe(-12);
    expect(loudVoice.makeupGainDb).toBe(0);
    expect(loudVoice.makeupGainLinear).toBe(1);
  });
});
