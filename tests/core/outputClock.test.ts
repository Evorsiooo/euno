import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AudioOutputClockAnchor,
  contextTimeSecToMs,
  ServerClockTracker,
  type ClockPingSample,
} from "../../core";

function ping(send: number, rtt: number, serverUtcMs: number): ClockPingSample {
  return {
    clientSendMonoMs: send,
    clientReceiveMonoMs: send + rtt,
    serverTimeUtcMs: serverUtcMs,
  };
}

describe("core/clock/outputClock — contextTimeSecToMs", () => {
  it("converts valid seconds to rounded non-negative integer ms and rejects invalid inputs", () => {
    expect(() => contextTimeSecToMs(Number.NaN)).toThrow("contextTimeSec must be a finite number");
    expect(() => contextTimeSecToMs(Number.POSITIVE_INFINITY)).toThrow(
      "contextTimeSec must be a finite number",
    );
    expect(() => contextTimeSecToMs(Number.NEGATIVE_INFINITY)).toThrow(
      "contextTimeSec must be a finite number",
    );
    expect(() => contextTimeSecToMs(-0.001)).toThrow("contextTimeSec must be non-negative");
    expect(() => contextTimeSecToMs(Number.MAX_SAFE_INTEGER)).toThrow(
      "contextTimeSec exceeds safe integer millisecond bounds",
    );

    expect(Object.is(contextTimeSecToMs(-0), 0)).toBe(true);
    expect(Object.is(contextTimeSecToMs(0), 0)).toBe(true);
    expect(contextTimeSecToMs(0.0004)).toBe(0);
    expect(contextTimeSecToMs(1.2344)).toBe(1234);
    expect(contextTimeSecToMs(1.2346)).toBe(1235);
  });
});

describe("core/clock/outputClock — ServerClockTracker", () => {
  it("validates configuration bounds and exposes clean initial state", () => {
    expect(() => new ServerClockTracker({ staleAfterMs: 0 })).toThrow("staleAfterMs must be > 0");
    expect(() => new ServerClockTracker({ staleAfterMs: -5 })).toThrow("staleAfterMs must be > 0");
    expect(() => new ServerClockTracker({ maxAcceptableRttMs: -1 })).toThrow(
      "maxAcceptableRttMs must be non-negative",
    );
    expect(() => new ServerClockTracker({ maxHistorySize: 0 })).toThrow(
      "maxHistorySize must be > 0",
    );

    const tracker = new ServerClockTracker();
    expect(tracker.staleAfterMs).toBe(60_000);
    expect(tracker.maxAcceptableRttMs).toBe(5_000);
    expect(tracker.maxHistorySize).toBe(8);
    expect(tracker.lastSyncMonoMs).toBeNull();
    expect(tracker.needsImmediateResync).toBe(false);
    expect(tracker.getSnapshot()).toBeNull();
    expect(tracker.getHistory()).toEqual([]);
    expect(tracker.estimateServerTimeUtcMs(1_000)).toBeNull();
    expect(tracker.isClockStale(1_000)).toBe(true);
    expect(() => tracker.isClockStale(Number.NaN)).toThrow("nowMonoMs must be a finite");
  });

  it("filters samples by maxAcceptableRttMs and keeps lowest-RTT active snapshot", () => {
    const tracker = new ServerClockTracker({ maxAcceptableRttMs: 200, staleAfterMs: 10_000 });

    expect(() => tracker.recordSample(ping(500, -1, 10_000))).toThrow(
      "clientReceiveMonoMs must be >= clientSendMonoMs",
    );
    expect(tracker.recordSample(ping(100, 201, 5_000))).toBeNull();
    expect(tracker.getSnapshot()).toBeNull();

    // Boundary RTT === maxAcceptableRttMs is accepted.
    const accepted = tracker.recordSample(ping(1_000, 200, 10_100));
    expect(accepted).toEqual({ offsetMs: 9_000, rttMs: 200, anchoredAtMonoMs: 1_200 });
    expect(tracker.lastSyncMonoMs).toBe(1_200);
    expect(tracker.estimateServerTimeUtcMs(1_500)).toBe(10_500);

    // Better RTT becomes active; later worse RTT updates lastSyncMonoMs without replacing best offset.
    const lowRtt = tracker.recordSample(ping(2_000, 20, 11_010));
    expect(lowRtt).toEqual({ offsetMs: 9_000, rttMs: 20, anchoredAtMonoMs: 2_020 });

    const higherRtt = tracker.recordSample(ping(3_000, 100, 12_550));
    expect(higherRtt?.offsetMs).toBe(9_500);
    expect(tracker.lastSyncMonoMs).toBe(3_100);
    expect(tracker.getSnapshot()).toEqual(lowRtt);

    // Equal-RTT tie-breaker favors newer snapshot.
    const tiedNewer = tracker.recordSample(ping(4_000, 20, 13_110));
    expect(tracker.getSnapshot()).toEqual(tiedNewer);
  });

  it("enforces stale age boundaries, pruning, maxHistorySize, and batch recordSamples", () => {
    const tracker = new ServerClockTracker({
      staleAfterMs: 1_000,
      maxAcceptableRttMs: 500,
      maxHistorySize: 2,
    });

    expect(tracker.recordSamples([])).toBeNull();
    expect(tracker.recordSamples([ping(0, 600, 1_000)])).toBeNull();

    const first = tracker.recordSamples([ping(100, 40, 2_020), ping(200, 10, 2_105)]);
    expect(first).toEqual({ offsetMs: 1_900, rttMs: 10, anchoredAtMonoMs: 210 });
    expect(tracker.isClockStale(1_209)).toBe(false);
    expect(tracker.isClockStale(1_210)).toBe(true);

    // At mono 1_210, cutoff is 210 -> first (anchoredAt 210) is pruned (> cutoffMs).
    tracker.recordSample(ping(1_190, 20, 3_200));
    expect(tracker.getHistory()).toHaveLength(1);
    expect(tracker.getSnapshot()?.anchoredAtMonoMs).toBe(1_210);

    // Push two more within stale window so maxHistorySize=2 evicts oldest.
    tracker.recordSample(ping(1_300, 50, 3_325));
    tracker.recordSample(ping(1_400, 60, 3_430));
    const history = tracker.getHistory();
    expect(history).toHaveLength(2);
    expect(history[0]?.anchoredAtMonoMs).toBe(1_350);
    expect(history[1]?.anchoredAtMonoMs).toBe(1_460);
    expect(tracker.getSnapshot()?.rttMs).toBe(50);

    // Returned history copy is isolated from internal mutations.
    (history as unknown as unknown[]).pop();
    expect(tracker.getHistory()).toHaveLength(2);
  });

  it("forces stale state and flushes pre-wake history on markWakeOrNetworkRecovery", () => {
    const tracker = new ServerClockTracker({ staleAfterMs: 60_000, maxAcceptableRttMs: 500 });
    tracker.recordSample(ping(1_000, 4, 10_002));
    expect(tracker.isClockStale(1_010)).toBe(false);

    tracker.markWakeOrNetworkRecovery();
    expect(tracker.needsImmediateResync).toBe(true);
    expect(tracker.isClockStale(1_010)).toBe(true);

    // Post-wake higher-RTT sample must replace pre-wake ultra-low-RTT sample.
    const postWake = tracker.recordSample(ping(5_000, 120, 20_060));
    expect(postWake).toEqual({ offsetMs: 15_000, rttMs: 120, anchoredAtMonoMs: 5_120 });
    expect(tracker.needsImmediateResync).toBe(false);
    expect(tracker.isClockStale(5_120)).toBe(false);
    expect(tracker.getHistory()).toEqual([postWake]);
    expect(tracker.getSnapshot()).toEqual(postWake);
  });
});

describe("core/clock/outputClock — AudioOutputClockAnchor", () => {
  it("validates anchor inputs and maps hardware time, latency, and slip", () => {
    const snapshot = { offsetMs: 100_000, rttMs: 20, anchoredAtMonoMs: 1_000 };

    expect(
      () =>
        new AudioOutputClockAnchor({
          contextTimeSec: -1,
          clientMonoMs: 1_000,
          clockSnapshot: snapshot,
        }),
    ).toThrow("contextTimeSec must be non-negative");

    expect(
      () =>
        new AudioOutputClockAnchor({
          contextTimeSec: 2,
          outputLatencyMs: -5,
          clientMonoMs: 1_000,
          clockSnapshot: snapshot,
        }),
    ).toThrow("outputLatencyMs must be non-negative");

    const anchor = new AudioOutputClockAnchor({
      contextTimeSec: 1.5,
      outputLatencyMs: 35,
      clientMonoMs: 2_000,
      clockSnapshot: snapshot,
    });
    expect(anchor.contextTimeMs).toBe(1_500);
    expect(anchor.outputLatencyMs).toBe(35);
    expect(anchor.anchoredServerTimeUtcMs).toBe(102_035);

    expect(anchor.contextTimeSecToServerUtcMs(2.0)).toBe(102_535);
    expect(anchor.serverUtcMsToContextTimeMs(102_535)).toBe(2_000);
    expect(anchor.serverUtcMsToContextTimeSec(102_535)).toBe(2);

    // Hardware ahead by +15ms vs monotonic elapsed, and behind by -25ms.
    expect(anchor.detectOutputClockSlipMs(2.015, 2_500)).toBe(15);
    expect(anchor.detectOutputClockSlipMs(1.975, 2_500)).toBe(-25);

    expect(() => anchor.checkOutputClockSlip(2.0, 2_500, -1)).toThrow(
      "maxSlipMs must be non-negative",
    );
    expect(anchor.checkOutputClockSlip(1.975, 2_500, 25)).toEqual({
      slipMs: -25,
      absSlipMs: 25,
      exceeded: false,
    });
    expect(anchor.checkOutputClockSlip(1.974, 2_500, 25)).toEqual({
      slipMs: -26,
      absSlipMs: 26,
      exceeded: true,
    });
  });

  it("satisfies round-trip, monotonicity, and latency shift properties", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500_000 }),
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1_000_000, max: 2_000_000_000 }),
        fc.integer({ min: 0, max: 300_000 }),
        fc.integer({ min: 0, max: 300_000 }),
        (anchorCtMs, latencyMs, clientMonoMs, offsetMs, t1Ms, deltaMs) => {
          const snapshot = { offsetMs, rttMs: 10, anchoredAtMonoMs: clientMonoMs };
          const anchor = new AudioOutputClockAnchor({
            contextTimeSec: anchorCtMs / 1_000,
            outputLatencyMs: latencyMs,
            clientMonoMs,
            clockSnapshot: snapshot,
          });
          const zeroLatencyAnchor = new AudioOutputClockAnchor({
            contextTimeSec: anchorCtMs / 1_000,
            clientMonoMs,
            clockSnapshot: snapshot,
          });

          expect(anchor.anchoredServerTimeUtcMs - zeroLatencyAnchor.anchoredServerTimeUtcMs).toBe(
            latencyMs,
          );

          const utc1 = anchor.contextTimeSecToServerUtcMs(t1Ms / 1_000);
          const utc2 = anchor.contextTimeSecToServerUtcMs((t1Ms + deltaMs) / 1_000);
          expect(utc2 - utc1).toBe(deltaMs);
          expect(anchor.serverUtcMsToContextTimeMs(utc1)).toBe(t1Ms);
          expect(anchor.serverUtcMsToContextTimeSec(utc1)).toBe(t1Ms / 1_000);
        },
      ),
    );
  });
});
