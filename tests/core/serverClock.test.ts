import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  clampInteger,
  computeClockSnapshot,
  computeProgressPermille,
  computeRemainingMs,
  selectBestClockSnapshot,
  toSafeIntegerMs,
  toServerTimeUtcMs,
} from "../../core";

describe("core/clock/serverClock", () => {
  it("rejects non-finite and unsafe numbers with descriptive messages in toSafeIntegerMs", () => {
    expect(() => toSafeIntegerMs(Number.NaN, "sample")).toThrow(
      "sample must be a finite number",
    );
    expect(() => toSafeIntegerMs(Number.POSITIVE_INFINITY)).toThrow(
      "timestamp must be a finite number",
    );
    expect(() => toSafeIntegerMs(Number.NEGATIVE_INFINITY)).toThrow(
      "timestamp must be a finite number",
    );
    expect(() => toSafeIntegerMs(Number.MAX_SAFE_INTEGER + 1000, "offset")).toThrow(
      "offset must be within safe integer bounds",
    );
    expect(toSafeIntegerMs(-42.9)).toBe(-42);
    expect(toSafeIntegerMs(42.9)).toBe(42);
    expect(Object.is(toSafeIntegerMs(-0.4), 0)).toBe(true);
    expect(Object.is(toSafeIntegerMs(-0), 0)).toBe(true);
  });

  it("rejects inverted and non-finite clock ping samples", () => {
    expect(() =>
      computeClockSnapshot({
        clientSendMonoMs: 500,
        clientReceiveMonoMs: 499,
        serverTimeUtcMs: 1_700_000_000_000,
      }),
    ).toThrow("clientReceiveMonoMs must be >= clientSendMonoMs");

    expect(() =>
      computeClockSnapshot({
        clientSendMonoMs: Number.NaN,
        clientReceiveMonoMs: 500,
        serverTimeUtcMs: 1_000,
      }),
    ).toThrow("clientSendMonoMs must be a finite number");

    expect(() =>
      computeClockSnapshot({
        clientSendMonoMs: 500,
        clientReceiveMonoMs: Number.NaN,
        serverTimeUtcMs: 1_000,
      }),
    ).toThrow("clientReceiveMonoMs must be a finite number");

    expect(() =>
      computeClockSnapshot({
        clientSendMonoMs: 500,
        clientReceiveMonoMs: 510,
        serverTimeUtcMs: Number.POSITIVE_INFINITY,
      }),
    ).toThrow("serverTimeUtcMs must be a finite number");
  });

  it("computes exact midpoint offset and roundtrips zero-RTT timestamps", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000_000 }),
        fc.integer({ min: 0, max: 4_000 }),
        fc.integer({ min: 1_600_000_000_000, max: 2_000_000_000_000 }),
        (sendMs, rttMs, serverMs) => {
          const receiveMs = sendMs + rttMs;
          const snapshot = computeClockSnapshot({
            clientSendMonoMs: sendMs,
            clientReceiveMonoMs: receiveMs,
            serverTimeUtcMs: serverMs,
          });

          expect(snapshot.rttMs).toBe(rttMs);
          expect(snapshot.anchoredAtMonoMs).toBe(receiveMs);
          const midpoint = sendMs + Math.trunc(rttMs / 2);
          expect(toServerTimeUtcMs(midpoint, snapshot)).toBe(serverMs);
        },
      ),
    );

    const sample = computeClockSnapshot({
      clientSendMonoMs: 100,
      clientReceiveMonoMs: 120,
      serverTimeUtcMs: 5_000,
    });
    expect(() => toServerTimeUtcMs(Number.NaN, sample)).toThrow("clientMonoMs must be a finite");
    expect(() =>
      toServerTimeUtcMs(100, { offsetMs: Number.NaN, rttMs: 0, anchoredAtMonoMs: 0 }),
    ).toThrow("snapshot.offsetMs must be a finite");
  });

  it("selects the lowest-RTT valid sample and respects exact boundary rules", () => {
    expect(selectBestClockSnapshot([])).toBeNull();
    expect(() => selectBestClockSnapshot([], -1)).toThrow(
      "maxAcceptableRttMs must be non-negative",
    );

    // maxAcceptableRttMs = 0 must allow zero-RTT samples and reject rtt = 1
    const zeroRtt = selectBestClockSnapshot(
      [
        { clientSendMonoMs: 100, clientReceiveMonoMs: 101, serverTimeUtcMs: 5_000 },
        { clientSendMonoMs: 200, clientReceiveMonoMs: 200, serverTimeUtcMs: 6_000 },
      ],
      0,
    );
    expect(zeroRtt).toEqual({ offsetMs: 5_800, rttMs: 0, anchoredAtMonoMs: 200 });

    // Inclusive maxAcceptableRttMs boundary + tie-breaking keeps earlier equal-RTT sample
    const tied = selectBestClockSnapshot(
      [
        { clientSendMonoMs: 100, clientReceiveMonoMs: 90, serverTimeUtcMs: 1_000 },
        { clientSendMonoMs: 100, clientReceiveMonoMs: Number.NaN, serverTimeUtcMs: 1_000 },
        { clientSendMonoMs: 100, clientReceiveMonoMs: 1_101, serverTimeUtcMs: 1_000 },
        { clientSendMonoMs: 200, clientReceiveMonoMs: 260, serverTimeUtcMs: 5_000 },
        { clientSendMonoMs: 300, clientReceiveMonoMs: 320, serverTimeUtcMs: 5_100 },
        { clientSendMonoMs: 400, clientReceiveMonoMs: 420, serverTimeUtcMs: 9_999 },
      ],
      1_000,
    );
    expect(tied).toEqual({
      offsetMs: 4_790,
      rttMs: 20,
      anchoredAtMonoMs: 320,
    });

    // When a later sample has higher RTT than an earlier valid sample, keep the earlier one
    const earlierBetter = selectBestClockSnapshot([
      { clientSendMonoMs: 100, clientReceiveMonoMs: 110, serverTimeUtcMs: 2_000 },
      { clientSendMonoMs: 200, clientReceiveMonoMs: 250, serverTimeUtcMs: 3_000 },
    ]);
    expect(earlierBetter?.rttMs).toBe(10);

    // Finite-but-unsafe timestamps must be skipped safely without throwing
    const unsafeSkipped = selectBestClockSnapshot([
      {
        clientSendMonoMs: 100,
        clientReceiveMonoMs: 110,
        serverTimeUtcMs: Number.MAX_SAFE_INTEGER + 10_000,
      },
      {
        clientSendMonoMs: Number.MAX_SAFE_INTEGER + 10_000,
        clientReceiveMonoMs: Number.MAX_SAFE_INTEGER + 10_050,
        serverTimeUtcMs: 2_000,
      },
      {
        clientSendMonoMs: 100,
        clientReceiveMonoMs: 120,
        serverTimeUtcMs: 5_000,
      },
    ]);
    expect(unsafeSkipped).toEqual({ offsetMs: 4_890, rttMs: 20, anchoredAtMonoMs: 120 });
  });

  it("clamps integers strictly within [min, max] including inclusive boundaries", () => {
    expect(() => clampInteger(5, 10, 2)).toThrow("min must be <= max");
    expect(() => clampInteger(Number.NaN, 0, 10)).toThrow("value must be a finite");
    expect(() => clampInteger(5, Number.NaN, 10)).toThrow("min must be a finite");
    expect(() => clampInteger(5, 0, Number.NaN)).toThrow("max must be a finite");

    expect(clampInteger(0, 0, 10)).toBe(0);
    expect(clampInteger(10, 0, 10)).toBe(10);
    expect(clampInteger(5, 5, 5)).toBe(5);
    expect(clampInteger(-1, 0, 10)).toBe(0);
    expect(clampInteger(11, 0, 10)).toBe(10);

    fc.assert(
      fc.property(
        fc.integer({ min: -100_000, max: 100_000 }),
        fc.integer({ min: -10_000, max: 10_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        (value, min, span) => {
          const max = min + span;
          const clamped = clampInteger(value, min, max);
          expect(clamped).toBeGreaterThanOrEqual(min);
          expect(clamped).toBeLessThanOrEqual(max);
          if (value >= min && value <= max) {
            expect(clamped).toBe(value);
          }
        },
      ),
    );
  });

  it("computes exact integer remaining duration and permille progress", () => {
    expect(() => computeRemainingMs(0, -1, 0)).toThrow("durationMs must be non-negative");
    expect(() => computeRemainingMs(Number.NaN, 100, 0)).toThrow("trackStartUtcMs must be a finite");
    expect(() => computeRemainingMs(0, Number.NaN, 0)).toThrow("durationMs must be a finite");
    expect(() => computeRemainingMs(0, 100, Number.NaN)).toThrow("nowUtcMs must be a finite");

    expect(computeRemainingMs(1_000, 0, 1_000)).toBe(0);
    expect(computeRemainingMs(1_000, 500, 1_000)).toBe(500);
    expect(computeRemainingMs(1_000, 500, 900)).toBe(500);
    expect(computeRemainingMs(1_000, 500, 1_200)).toBe(300);
    expect(computeRemainingMs(1_000, 500, 1_500)).toBe(0);
    expect(computeRemainingMs(1_000, 500, 1_700)).toBe(0);

    expect(() => computeProgressPermille(Number.NaN, 100)).toThrow("elapsedMs must be a finite");
    expect(() => computeProgressPermille(10, Number.NaN)).toThrow("durationMs must be a finite");
    expect(computeProgressPermille(50, 0)).toBe(0);
    expect(computeProgressPermille(50, -10)).toBe(0);
    expect(computeProgressPermille(-10, 1_000)).toBe(0);
    expect(computeProgressPermille(500, 1_000)).toBe(500);
    expect(computeProgressPermille(1_500, 1_000)).toBe(1_000);

    fc.assert(
      fc.property(
        fc.integer({ min: 1_000_000, max: 2_000_000_000 }),
        fc.integer({ min: 1, max: 3_600_000 }),
        fc.integer({ min: -60_000, max: 4_000_000 }),
        (startMs, durationMs, deltaMs) => {
          const nowMs = startMs + deltaMs;
          const remaining = computeRemainingMs(startMs, durationMs, nowMs);
          expect(Number.isInteger(remaining)).toBe(true);
          expect(remaining).toBeGreaterThanOrEqual(0);
          expect(remaining).toBeLessThanOrEqual(durationMs);

          const permille = computeProgressPermille(deltaMs, durationMs);
          expect(Number.isInteger(permille)).toBe(true);
          expect(permille).toBeGreaterThanOrEqual(0);
          expect(permille).toBeLessThanOrEqual(1000);
        },
      ),
    );
  });
});
