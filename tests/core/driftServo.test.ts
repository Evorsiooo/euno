import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { evaluatePlaybackDrift, mediaMs, type BrowserEngineProfile, type DriftServoConfig } from "../../core";

interface Case {
  readonly actual?: number;
  readonly expected?: number;
  readonly rate?: number;
  readonly sinceLoadMs?: number;
  readonly sinceSeekMs?: number | null;
}

function drift(engineProfile: BrowserEngineProfile, c: Case = {}, config?: DriftServoConfig) {
  return evaluatePlaybackDrift(
    {
      engineProfile,
      expectedPositionMs: mediaMs(c.expected ?? 10_500),
      actualPositionMs: mediaMs(c.actual ?? 10_500),
      playbackRate: c.rate ?? 1,
      sinceLoadMs: c.sinceLoadMs ?? 5_000,
      sinceSeekMs: c.sinceSeekMs ?? null,
    },
    config,
  );
}

describe("core/playback/driftServo", () => {
  it("rejects invalid servo configs", () => {
    expect(() => drift("standard", {}, { deadbandMs: -1 })).toThrow("deadbandMs must be >= 0 and <= hardSeekThresholdMs");
    expect(() => drift("standard", {}, { deadbandMs: 100, hardSeekThresholdMs: 99 })).toThrow(
      "deadbandMs must be >= 0 and <= hardSeekThresholdMs",
    );
    expect(() => drift("standard", {}, { standardRateMin: 0, standardRateMax: 1.05 })).toThrow(
      "standard rate bounds must be finite, > 0, and min <= max",
    );
    expect(() => drift("standard", {}, { conservativeRateMin: 1.02, conservativeRateMax: 1.01 })).toThrow(
      "conservative rate bounds must be finite, > 0, and min <= max",
    );
    expect(() => drift("standard", {}, { standardRateGainPerMs: -0.001 })).toThrow("standardRateGainPerMs must be finite and >= 0");
  });

  it("enforces the deadband boundary and resets a skewed rate back to 1", () => {
    expect(drift("standard", { actual: 10_460 })).toEqual({ kind: "noop", driftMs: 40, expectedPositionMs: 10_500 });
    expect(drift("standard", { actual: 10_490, rate: 1.01 })).toEqual({
      kind: "rate_nudge",
      playbackRate: 1,
      driftMs: 10,
      expectedPositionMs: 10_500,
    });
    expect(drift("standard", { actual: 10_459 }).kind).toBe("rate_nudge");
  });

  it("applies profile-specific rate nudges in the soft band and clamps bounds", () => {
    expect(drift("standard", { actual: 10_300 })).toEqual({ kind: "rate_nudge", playbackRate: 1.02, driftMs: 200, expectedPositionMs: 10_500 });
    expect(drift("standard", { actual: 9_000 })).toEqual({ kind: "rate_nudge", playbackRate: 1.03, driftMs: 1_500, expectedPositionMs: 10_500 });
    expect(drift("webkit", { actual: 10_800 })).toEqual({ kind: "rate_nudge", playbackRate: 0.985, driftMs: -300, expectedPositionMs: 10_500 });
    expect(drift("firefox", { actual: 10_300 })).toEqual({ kind: "rate_nudge", playbackRate: 1.0075, driftMs: 200, expectedPositionMs: 10_500 });
    expect(drift("firefox", { actual: 11_100 })).toEqual({ kind: "rate_nudge", playbackRate: 0.985, driftMs: -600, expectedPositionMs: 10_500 });
  });

  it("seeks at once on standard and firefox, and spaces seeks out on WebKit", () => {
    expect(drift("firefox", { actual: 8_500, sinceLoadMs: 100 })).toEqual({ kind: "seek", positionMs: 10_500, driftMs: 2_000, expectedPositionMs: 10_500 });
    expect(drift("standard", { actual: 8_500, sinceLoadMs: 100 }).kind).toBe("seek");

    expect(drift("webkit", { actual: 8_500, sinceLoadMs: 1_499 })).toEqual({
      kind: "defer_seek",
      reason: "settling_after_load",
      driftMs: 2_000,
      expectedPositionMs: 10_500,
      retryAfterMs: 1,
    });
    expect(drift("webkit", { actual: 8_500, sinceLoadMs: 1_500 }).kind).toBe("seek");
    expect(drift("webkit", { actual: 8_500, sinceLoadMs: 9_000, sinceSeekMs: 2_999 })).toEqual({
      kind: "defer_seek",
      reason: "seek_cooldown",
      driftMs: 2_000,
      expectedPositionMs: 10_500,
      retryAfterMs: 1,
    });
    expect(drift("webkit", { actual: 8_500, sinceLoadMs: 9_000, sinceSeekMs: 3_000 }).kind).toBe("seek");
  });

  it("holds rate-clamp and deadband invariants across randomized inputs", () => {
    const profileArb = fc.constantFrom<BrowserEngineProfile>("standard", "webkit", "firefox");
    fc.assert(
      fc.property(profileArb, fc.integer({ min: 0, max: 120_000 }), fc.integer({ min: 0, max: 120_000 }), (profile, expected, actual) => {
        const correction = drift(profile, { expected, actual });
        if (Math.abs(expected - actual) <= 40) {
          expect(correction.kind).toBe("noop");
        }
        if (correction.kind === "rate_nudge") {
          const min = profile === "standard" ? 0.97 : 0.985;
          const max = profile === "standard" ? 1.03 : 1.015;
          expect(correction.playbackRate).toBeGreaterThanOrEqual(min);
          expect(correction.playbackRate).toBeLessThanOrEqual(max);
        }
      }),
    );
  });
});
