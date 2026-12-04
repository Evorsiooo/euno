import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIER_LADDER_CONFIG,
  DEVICE_TIER_ORDER,
  createTierLadderState,
  evaluateDeviceTierStep,
  getTierCapabilities,
  type DeviceHealthSample,
  type DeviceTier,
} from "../../core";

const rank = (tier: DeviceTier): number => DEVICE_TIER_ORDER.indexOf(tier);

function samePipeline(a: DeviceTier, b: DeviceTier): boolean {
  const x = getTierCapabilities(a);
  const y = getTierCapabilities(b);
  return (
    x.allowBeatmatchTimeStretch === y.allowBeatmatchTimeStretch &&
    x.allowFullPcmDecode === y.allowFullPcmDecode &&
    x.allowLiveEqFx === y.allowLiveEqFx &&
    x.crossfadeMode === y.crossfadeMode
  );
}

const sampleArb: fc.Arbitrary<DeviceHealthSample> = fc.record({
  frameDropRatio: fc.constantFrom(0, 0.05, 0.1, 0.25, 0.9),
  audioGlitchCount: fc.constantFrom(0, 1, 5),
  eventLoopLagMs: fc.constantFrom(0, 25, 50, 80, 400),
  tabHidden: fc.boolean(),
});

const stepArb = fc.record({
  sample: sampleArb,
  deltaMs: fc.integer({ min: 0, max: 40_000 }),
  transition: fc.boolean(),
});

const runArb = fc.array(stepArb, { minLength: 1, maxLength: 80 });

interface Trace {
  readonly nowMs: number;
  readonly transition: boolean;
  readonly sample: DeviceHealthSample;
  readonly prev: ReturnType<typeof createTierLadderState>;
  readonly next: ReturnType<typeof createTierLadderState>;
}

function run(
  steps: readonly { sample: DeviceHealthSample; deltaMs: number; transition: boolean }[],
  override: "auto" | "full" | "lite" = "auto",
): Trace[] {
  let state = createTierLadderState(override);
  let nowMs = 0;
  const traces: Trace[] = [];
  for (const step of steps) {
    nowMs += step.deltaMs;
    const next = evaluateDeviceTierStep(state, step.sample, nowMs, step.transition);
    traces.push({ nowMs, transition: step.transition, sample: step.sample, prev: state, next });
    state = next;
  }
  return traces;
}

describe("core/tiering step-down hysteresis (properties)", () => {
  it("never skips a level: the visual tier moves at most one step per sample", () => {
    fc.assert(
      fc.property(runArb, (steps) => {
        for (const t of run(steps)) {
          expect(Math.abs(rank(t.next.visualTier) - rank(t.prev.visualTier))).toBeLessThanOrEqual(1);
        }
      }),
    );
  });

  it("audio never runs lighter than the visuals, and never lags more than one pending step", () => {
    fc.assert(
      fc.property(runArb, (steps) => {
        for (const t of run(steps)) {
          expect(rank(t.next.audioTier)).toBeLessThanOrEqual(rank(t.next.visualTier));
          if (t.next.pendingAudioTier !== null) {
            expect(t.next.pendingAudioTier).toBe(t.next.visualTier);
          }
        }
      }),
    );
  });

  it("never switches to a lighter audio pipeline while a transition is active", () => {
    fc.assert(
      fc.property(runArb, (steps) => {
        for (const t of run(steps)) {
          if (!t.transition) continue;
          const lighter = rank(t.next.audioTier) > rank(t.prev.audioTier);
          if (lighter) {
            expect(samePipeline(t.next.audioTier, t.prev.audioTier)).toBe(true);
          }
        }
      }),
    );
  });

  it("keeps the step-down cooldown between two step-downs", () => {
    fc.assert(
      fc.property(runArb, (steps) => {
        let lastDownMs: number | null = null;
        for (const t of run(steps)) {
          if (rank(t.next.visualTier) > rank(t.prev.visualTier)) {
            if (lastDownMs !== null) {
              expect(t.nowMs - lastDownMs).toBeGreaterThanOrEqual(DEFAULT_TIER_LADDER_CONFIG.stepDownCooldownMs);
            }
            lastDownMs = t.nowMs;
          }
        }
      }),
    );
  });

  it("waits the step-up cooldown after any step before stepping up", () => {
    fc.assert(
      fc.property(runArb, (steps) => {
        let lastStepMs: number | null = null;
        for (const t of run(steps)) {
          const moved = rank(t.next.visualTier) - rank(t.prev.visualTier);
          if (moved < 0 && lastStepMs !== null) {
            expect(t.nowMs - lastStepMs).toBeGreaterThanOrEqual(DEFAULT_TIER_LADDER_CONFIG.stepUpCooldownMs);
          }
          if (moved !== 0) lastStepMs = t.nowMs;
        }
      }),
    );
  });

  it("ignores every sample taken while the tab is hidden", () => {
    fc.assert(
      fc.property(runArb, (steps) => {
        for (const t of run(steps)) {
          if (t.sample.tabHidden !== true) continue;
          expect(t.next.visualTier).toBe(t.prev.visualTier);
          expect(t.next.consecutivePressureSamples).toBe(0);
          expect(t.next.consecutiveHealthySamples).toBe(0);
        }
      }),
    );
  });

  it("holds the manual overrides: full never leaves full, lite never goes above lightweight", () => {
    fc.assert(
      fc.property(runArb, (steps) => {
        for (const t of run(steps, "full")) expect(t.next.visualTier).toBe("full");
        for (const t of run(steps, "lite")) {
          expect(rank(t.next.visualTier)).toBeGreaterThanOrEqual(rank("lightweight_crossfade"));
        }
      }),
    );
  });
});
