import { describe, expect, it } from "vitest";
import { createTierLadderState, evaluateDeviceTierStep } from "../../core";

describe("device tier: bad network or weak device", () => {
  it("does not step down, or count as healthy, when sound breaks off on a device that keeps up", () => {
    let state = createTierLadderState("auto", { stepDownSampleCount: 1, stepDownCooldownMs: 0 });
    for (const at of [10, 20, 30]) {
      state = evaluateDeviceTierStep(state, { frameDropRatio: 0.05, audioGlitchCount: 5, eventLoopLagMs: 25 }, at, false);
    }
    expect(state).toMatchObject({ audioTier: "full", consecutivePressureSamples: 0, consecutiveHealthySamples: 0 });
    state = evaluateDeviceTierStep(state, { frameDropRatio: 0.06, audioGlitchCount: 1, eventLoopLagMs: 0 }, 40, false);
    expect(state.audioTier).toBe("visual_trim");
  });
});
