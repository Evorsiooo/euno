import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  computeExpectedMediaPositionMs,
  evaluatePlaybackDrift,
  type BrowserEngineProfile,
  type DeckSnapshot,
  type DriftServoConfig,
  type ScheduledTimelineItem,
} from "../../core";

function makeItem(overrides: Partial<ScheduledTimelineItem> = {}): ScheduledTimelineItem {
  return {
    channelId: "ch-main",
    itemId: "item-1",
    trackId: "track-1",
    mediaUrl: "https://cdn.example/track-1.opus",
    startUtcMs: 1_000_000,
    durationMs: 120_000,
    trimStartMs: 500,
    cueInMs: 500,
    cueOutMs: 120_500,
    integratedLufs: -14,
    isJingle: false,
    ...overrides,
  };
}

function makeDeck(overrides: Partial<DeckSnapshot> = {}): DeckSnapshot {
  return {
    deckId: "A",
    itemId: "item-1",
    trackId: "track-1",
    mediaUrl: "https://cdn.example/track-1.opus",
    loadedAtMonoMs: 10_000,
    lastSeekAtMonoMs: null,
    lastProgressAtMonoMs: 15_000,
    mediaPositionMs: 10_500,
    durationMs: 120_000,
    gain: 1,
    playbackRate: 1,
    ready: true,
    playing: true,
    ...overrides,
  };
}

function evalDrift(
  engineProfile: BrowserEngineProfile,
  deckOverrides: Partial<DeckSnapshot>,
  nowMonoMs = 15_000,
  serverNowUtcMs = 1_010_000,
  config?: DriftServoConfig,
) {
  return evaluatePlaybackDrift(
    { engineProfile, item: makeItem(), deck: makeDeck(deckOverrides), serverNowUtcMs, nowMonoMs },
    config,
  );
}

describe("core/playback/driftServo — computeExpectedMediaPositionMs", () => {
  it("clamps expected position to [trimStartMs, trimStartMs + durationMs] and validates bounds", () => {
    const item = makeItem({ startUtcMs: 10_000, trimStartMs: 250, durationMs: 60_000 });
    expect(computeExpectedMediaPositionMs(item, 9_500)).toBe(250);
    expect(computeExpectedMediaPositionMs(item, 10_000)).toBe(250);
    expect(computeExpectedMediaPositionMs(item, 25_000)).toBe(15_250);
    expect(computeExpectedMediaPositionMs(item, 70_000)).toBe(60_250);
    expect(computeExpectedMediaPositionMs(item, 90_000)).toBe(60_250);

    expect(() => computeExpectedMediaPositionMs(makeItem({ trimStartMs: -1 }), 10_000)).toThrow(
      "item trimStartMs and durationMs must be non-negative",
    );
    expect(() => computeExpectedMediaPositionMs(makeItem({ durationMs: -1 }), 10_000)).toThrow(
      "item trimStartMs and durationMs must be non-negative",
    );
    expect(() => computeExpectedMediaPositionMs(item, Number.NaN)).toThrow(
      "serverNowUtcMs must be a finite number",
    );
  });
});

describe("core/playback/driftServo — evaluatePlaybackDrift", () => {
  it("rejects invalid servo configs and invalid runtime timestamps", () => {
    expect(() => evalDrift("standard", {}, 15_000, 1_010_000, { deadbandMs: -1 })).toThrow(
      "deadbandMs must be >= 0 and <= hardSeekThresholdMs",
    );
    expect(() =>
      evalDrift("standard", {}, 15_000, 1_010_000, { deadbandMs: 100, hardSeekThresholdMs: 99 }),
    ).toThrow("deadbandMs must be >= 0 and <= hardSeekThresholdMs");
    expect(() =>
      evalDrift("standard", {}, 15_000, 1_010_000, { standardRateMin: 0, standardRateMax: 1.05 }),
    ).toThrow("standard rate bounds must be finite, > 0, and min <= max");
    expect(() =>
      evalDrift("standard", {}, 15_000, 1_010_000, { conservativeRateMin: 1.02, conservativeRateMax: 1.01 }),
    ).toThrow("conservative rate bounds must be finite, > 0, and min <= max");
    expect(() =>
      evalDrift("standard", {}, 15_000, 1_010_000, { standardRateGainPerMs: -0.001 }),
    ).toThrow("standardRateGainPerMs must be finite and >= 0");
    expect(() => evalDrift("standard", {}, Number.POSITIVE_INFINITY)).toThrow(
      "nowMonoMs must be a finite number",
    );
    expect(() => evalDrift("standard", { mediaPositionMs: Number.NaN })).toThrow(
      "deck.mediaPositionMs must be a finite number",
    );
  });

  it("returns noop when deck is not ready, not playing, or bound to another item", () => {
    expect(evalDrift("standard", { ready: false })).toEqual({ kind: "noop", driftMs: 0, expectedPositionMs: 10_500 });
    expect(evalDrift("standard", { playing: false })).toEqual({ kind: "noop", driftMs: 0, expectedPositionMs: 10_500 });
    expect(evalDrift("standard", { itemId: "other-item" })).toEqual({ kind: "noop", driftMs: 0, expectedPositionMs: 10_500 });
  });

  it("enforces deadband boundary and resets skewed playbackRate back to 1", () => {
    expect(evalDrift("standard", { mediaPositionMs: 10_460, playbackRate: 1 })).toEqual({
      kind: "noop",
      driftMs: 40,
      expectedPositionMs: 10_500,
    });
    expect(evalDrift("standard", { mediaPositionMs: 10_490, playbackRate: 1.01 })).toEqual({
      kind: "rate_nudge",
      playbackRate: 1,
      driftMs: 10,
      expectedPositionMs: 10_500,
    });
    expect(evalDrift("standard", { mediaPositionMs: 10_459, playbackRate: 1 }).kind).toBe("rate_nudge");
  });

  it("applies profile-specific rate nudges in soft band and clamps bounds", () => {
    expect(evalDrift("standard", { mediaPositionMs: 10_300 })).toEqual({
      kind: "rate_nudge",
      playbackRate: 1.02,
      driftMs: 200,
      expectedPositionMs: 10_500,
    });
    expect(evalDrift("standard", { mediaPositionMs: 9_000 })).toEqual({
      kind: "rate_nudge",
      playbackRate: 1.03,
      driftMs: 1_500,
      expectedPositionMs: 10_500,
    });
    expect(evalDrift("webkit", { mediaPositionMs: 10_800 })).toEqual({
      kind: "rate_nudge",
      playbackRate: 0.985,
      driftMs: -300,
      expectedPositionMs: 10_500,
    });
    expect(evalDrift("firefox", { mediaPositionMs: 10_300 })).toEqual({
      kind: "rate_nudge",
      playbackRate: 1.0075,
      driftMs: 200,
      expectedPositionMs: 10_500,
    });
    expect(evalDrift("firefox", { mediaPositionMs: 11_100 })).toEqual({
      kind: "rate_nudge",
      playbackRate: 0.985,
      driftMs: -600,
      expectedPositionMs: 10_500,
    });
  });

  it("enforces WebKit premature-seek and seek-cooldown guards while seeking immediately on standard/firefox", () => {
    expect(evalDrift("firefox", { mediaPositionMs: 8_500, loadedAtMonoMs: null }, 10_100)).toEqual({
      kind: "seek",
      positionMs: 10_500,
      driftMs: 2_000,
      expectedPositionMs: 10_500,
    });

    // WebKit: null loadedAtMonoMs defers full minSettleAfterLoadMs.
    expect(evalDrift("webkit", { mediaPositionMs: 8_500, loadedAtMonoMs: null }, 10_100)).toEqual({
      kind: "defer_seek",
      reason: "settling_after_load",
      driftMs: 2_000,
      expectedPositionMs: 10_500,
      retryAfterMs: 1_500,
    });

    // WebKit settling boundary: 11_499 defers 1ms, 11_500 seeks.
    expect(evalDrift("webkit", { mediaPositionMs: 8_500, loadedAtMonoMs: 10_000 }, 11_499)).toEqual({
      kind: "defer_seek",
      reason: "settling_after_load",
      driftMs: 2_000,
      expectedPositionMs: 10_500,
      retryAfterMs: 1,
    });
    expect(evalDrift("webkit", { mediaPositionMs: 8_500, loadedAtMonoMs: 10_000 }, 11_500)).toEqual({
      kind: "seek",
      positionMs: 10_500,
      driftMs: 2_000,
      expectedPositionMs: 10_500,
    });

    // WebKit seek cooldown boundary: 14_999 defers 1ms, 15_000 seeks.
    expect(
      evalDrift("webkit", { mediaPositionMs: 8_500, loadedAtMonoMs: 10_000, lastSeekAtMonoMs: 12_000 }, 14_999),
    ).toEqual({
      kind: "defer_seek",
      reason: "seek_cooldown",
      driftMs: 2_000,
      expectedPositionMs: 10_500,
      retryAfterMs: 1,
    });
    expect(
      evalDrift("webkit", { mediaPositionMs: 8_500, loadedAtMonoMs: 10_000, lastSeekAtMonoMs: 12_000 }, 15_000),
    ).toEqual({
      kind: "seek",
      positionMs: 10_500,
      driftMs: 2_000,
      expectedPositionMs: 10_500,
    });
  });

  it("holds rate-clamp and deadband invariants across randomized inputs", () => {
    const profileArb = fc.constantFrom<BrowserEngineProfile>("standard", "webkit", "firefox");
    fc.assert(
      fc.property(
        profileArb,
        fc.integer({ min: 0, max: 120_000 }),
        fc.integer({ min: 0, max: 120_000 }),
        (profile, elapsedMs, actualPosMs) => {
          const item = makeItem({ startUtcMs: 1_000_000, trimStartMs: 0, durationMs: 120_000 });
          const correction = evaluatePlaybackDrift({
            engineProfile: profile,
            item,
            deck: makeDeck({ mediaPositionMs: actualPosMs, playbackRate: 1 }),
            serverNowUtcMs: 1_000_000 + elapsedMs,
            nowMonoMs: 20_000,
          });
          if (Math.abs(elapsedMs - actualPosMs) <= 40) {
            expect(correction.kind).toBe("noop");
          }
          if (correction.kind === "rate_nudge") {
            const min = profile === "standard" ? 0.97 : 0.985;
            const max = profile === "standard" ? 1.03 : 1.015;
            expect(correction.playbackRate).toBeGreaterThanOrEqual(min);
            expect(correction.playbackRate).toBeLessThanOrEqual(max);
          }
        },
      ),
    );
  });
});
