import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  evaluatePlaybackDrift,
  getTierCapabilities,
  isTempoActive,
  mediaAdvanceMs,
  mediaMs,
  parseScheduledTimeline,
  planAutomixTransition,
  rateAt,
  tempoEndMs,
  wallClockForMediaMs,
  type PreparedTrackCueMeta,
  type TempoShape,
} from "../../core";
import { makeItem } from "./support/playbackSim";

const shape = (ratio: number, holdMs: number, returnMs: number): TempoShape => ({ ratio, holdMs, returnMs });

describe("core/playback/tempo: planned rate and media position", () => {
  it("holds the ratio, eases back linearly, then plays at 1", () => {
    const s = shape(1.05, 4_000, 10_000);
    expect(rateAt(s, 0)).toBe(1.05);
    expect(rateAt(s, 4_000)).toBe(1.05);
    expect(rateAt(s, 9_000)).toBeCloseTo(1.025, 12);
    expect(rateAt(s, 14_000)).toBe(1);
    expect(rateAt(s, 99_000)).toBe(1);
    expect(tempoEndMs(s)).toBe(14_000);
  });

  it("adds up the media played: hold, ramp, then rate 1", () => {
    const s = shape(1.05, 4_000, 10_000);
    expect(mediaAdvanceMs(s, 2_000)).toBeCloseTo(2_100, 9);
    expect(mediaAdvanceMs(s, 4_000)).toBeCloseTo(4_200, 9);
    // The ramp covers the average of 1.05 and 1 for its length.
    expect(mediaAdvanceMs(s, 14_000)).toBeCloseTo(4_200 + 10_250, 9);
    expect(mediaAdvanceMs(s, 20_000)).toBeCloseTo(4_200 + 10_250 + 6_000, 9);
    expect(mediaAdvanceMs(s, -5)).toBe(0);
  });

  it("a ratio of 1 is not tempo matching at all", () => {
    const s = shape(1, 4_000, 10_000);
    expect(isTempoActive(s)).toBe(false);
    expect(tempoEndMs(s)).toBe(0);
    expect(mediaAdvanceMs(s, 7_777)).toBe(7_777);
    expect(wallClockForMediaMs(s, 7_777)).toBe(7_777);
  });

  it("works with no ramp (the rate steps straight back to 1)", () => {
    const s = shape(0.95, 3_000, 0);
    expect(rateAt(s, 3_000)).toBe(0.95);
    expect(rateAt(s, 3_001)).toBe(1);
    expect(mediaAdvanceMs(s, 3_000)).toBeCloseTo(2_850, 9);
    expect(mediaAdvanceMs(s, 5_000)).toBeCloseTo(4_850, 9);
    expect(wallClockForMediaMs(s, 4_850)).toBeCloseTo(5_000, 9);
  });

  const arbShape = fc.record({
    ratio: fc.double({ min: 0.92, max: 1.08, noNaN: true }),
    holdMs: fc.integer({ min: 0, max: 30_000 }),
    returnMs: fc.integer({ min: 0, max: 60_000 }),
  });

  it("property: wall-clock time and media time convert back and forth", () => {
    fc.assert(
      fc.property(arbShape, fc.integer({ min: 0, max: 600_000 }), (s, elapsed) => {
        expect(wallClockForMediaMs(s, mediaAdvanceMs(s, elapsed))).toBeCloseTo(elapsed, 4);
      }),
    );
  });

  it("property: the media position never goes backwards and is continuous", () => {
    fc.assert(
      fc.property(arbShape, fc.integer({ min: 0, max: 300_000 }), fc.integer({ min: 0, max: 5_000 }), (s, a, step) => {
        const delta = mediaAdvanceMs(s, a + step) - mediaAdvanceMs(s, a);
        expect(delta).toBeGreaterThanOrEqual(-1e-6);
        // Rate stays within [0.92, 1.08], so no jump can exceed that.
        expect(delta).toBeLessThanOrEqual(step * 1.08 + 1e-6);
        expect(delta).toBeGreaterThanOrEqual(step * 0.92 - 1e-6);
      }),
    );
  });

  it("property: the position is the integral of the planned rate", () => {
    fc.assert(
      // A return time of at least 1 s keeps the rate continuous, so the 50 ms trapezoid sum is a fair reference.
      fc.property(arbShape, fc.integer({ min: 1_000, max: 60_000 }), fc.integer({ min: 0, max: 100_000 }), (shape0, returnMs, elapsed) => {
        const s = { ...shape0, returnMs };
        let sum = 0;
        const step = 50;
        for (let t = 0; t < elapsed; t += step) {
          const end = Math.min(t + step, elapsed);
          sum += ((rateAt(s, t) + rateAt(s, end)) / 2) * (end - t);
        }
        expect(mediaAdvanceMs(s, elapsed)).toBeCloseTo(sum, 0);
      }),
      { numRuns: 60 },
    );
  });

  it("property: the rate stays between 1 and the ratio and returns to 1 for good", () => {
    fc.assert(
      fc.property(arbShape, fc.integer({ min: 0, max: 200_000 }), (s, elapsed) => {
        const rate = rateAt(s, elapsed);
        expect(rate).toBeGreaterThanOrEqual(Math.min(1, s.ratio) - 1e-12);
        expect(rate).toBeLessThanOrEqual(Math.max(1, s.ratio) + 1e-12);
        // The ratio is still in force at the last instant of the hold, which only matters with no return time.
        if (elapsed > s.holdMs && elapsed >= s.holdMs + s.returnMs) {
          expect(rate).toBe(1);
        }
      }),
    );
  });
});

describe("timeline: tempo fields", () => {
  const prev = makeItem("t1", 0, 64_000);
  const parse = (item: Partial<ReturnType<typeof makeItem>>, limits?: { min?: number; max?: number }) =>
    parseScheduledTimeline([prev, makeItem("t2", 60_000, 60_000, item)], limits).items.find((i) => i.itemId === "t2");

  it("takes the hold from the overlap with the previous item", () => {
    const item = parse({ tempoRatio: 1.05, tempoReturnMs: 10_000 });
    expect(item).toMatchObject({ tempoRatio: 1.05, tempoHoldMs: 4_000, tempoReturnMs: 10_000 });
  });

  it("items without tempo fields are not tempo matched", () => {
    expect(parse({})).toMatchObject({ tempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 });
  });

  it("plays untouched when there is no overlap, no previous item, or the item is a jingle", () => {
    const noOverlap = parseScheduledTimeline([makeItem("t1", 0, 50_000), makeItem("t2", 60_000, 60_000, { tempoRatio: 1.05, tempoReturnMs: 1_000 })]).items[1];
    expect(noOverlap).toMatchObject({ tempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 });
    const first = parseScheduledTimeline([makeItem("t2", 60_000, 60_000, { tempoRatio: 1.05, tempoReturnMs: 1_000 })]).items[0];
    expect(first).toMatchObject({ tempoRatio: 1, tempoReturnMs: 0 });
    expect(parse({ tempoRatio: 1.05, tempoReturnMs: 1_000, isJingle: true })).toMatchObject({ tempoRatio: 1, tempoReturnMs: 0 });
  });

  it("a ratio outside the station's range is ignored, not trusted", () => {
    expect(parse({ tempoRatio: 1.2, tempoReturnMs: 1_000 })).toMatchObject({ tempoRatio: 1 });
    expect(parse({ tempoRatio: 1.2, tempoReturnMs: 1_000 }, { max: 1.25 })).toMatchObject({ tempoRatio: 1.2 });
    expect(parse({ tempoRatio: 0.93 }, { min: 0.95 })).toMatchObject({ tempoRatio: 1 });
    expect(parse({ tempoRatio: 1.08 })).toMatchObject({ tempoRatio: 1.08 });
    expect(parse({ tempoRatio: 0.92 })).toMatchObject({ tempoRatio: 0.92 });
  });

  it("uses the hold the server sent, even when the previous item is no longer listed", () => {
    const only = parseScheduledTimeline([makeItem("t2", 60_000, 60_000, { tempoRatio: 1.05, tempoReturnMs: 10_000, tempoHoldMs: 4_000 })]).items[0];
    expect(only).toMatchObject({ tempoRatio: 1.05, tempoHoldMs: 4_000, tempoReturnMs: 10_000 });
    expect(parse({ tempoRatio: 1.05, tempoHoldMs: 2_500 })).toMatchObject({ tempoHoldMs: 2_500 });
    expect(parse({ tempoRatio: 1.05, tempoHoldMs: 999_999 })).toMatchObject({ tempoHoldMs: 60_000 });
    expect(parse({ tempoRatio: 1.05, tempoHoldMs: 0 })).toMatchObject({ tempoRatio: 1, tempoHoldMs: 0 });
    expect(parseScheduledTimeline([makeItem("t2", 0, 1_000, { tempoHoldMs: -1 })])).toEqual({ items: [], rejected: 1 });
  });

  it("drops an item with a bad tempo number", () => {
    for (const bad of [{ tempoRatio: 0 }, { tempoRatio: -1 }, { tempoRatio: Number.NaN }, { tempoReturnMs: -1 }, { tempoReturnMs: Number.POSITIVE_INFINITY }]) {
      const result = parseScheduledTimeline([makeItem("t2", 0, 1_000, bad)]);
      expect(result).toEqual({ items: [], rejected: 1 });
    }
  });

  it("does not hold longer than the item is on air", () => {
    const items = parseScheduledTimeline([makeItem("t1", 0, 100_000), makeItem("t2", 10_000, 5_000, { tempoRatio: 1.05, tempoReturnMs: 1_000 })]).items;
    expect(items[1]?.tempoHoldMs).toBe(5_000);
  });
});

describe("planner: tempo plan", () => {
  const meta = (extra: Partial<PreparedTrackCueMeta>): PreparedTrackCueMeta => ({
    trackId: "x", durationMs: 200_000, bpm: 120, beatOffsetMs: null, cueInMs: 0, cueOutMs: null, introEndMs: null, outroStartMs: null,
    integratedLufs: null, truePeakDb: null, allowLoopMix: false, isJingle: false, ...extra,
  });
  const base = { outgoing: meta({ bpm: 126 }), incoming: meta({ bpm: 120 }), tierCapabilities: getTierCapabilities("full") };

  it("sends the hold (the crossfade) and the return time with the ratio", () => {
    const plan = planAutomixTransition({ ...base, defaultCrossfadeMs: 6_000 });
    expect(plan).toMatchObject({ isBeatmatched: true, tempoHoldMs: 6_000, tempoReturnMs: 20_000 });
    expect(plan.incomingTempoRatio).toBeCloseTo(1.05, 9);
    expect(planAutomixTransition({ ...base, tempoReturnMs: 5_000 }).tempoReturnMs).toBe(5_000);
  });

  it("does not match tempo while the outgoing track is still easing back", () => {
    const plan = planAutomixTransition({ ...base, outgoingStillReturning: true });
    expect(plan).toMatchObject({ isBeatmatched: false, incomingTempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 });
    expect(planAutomixTransition({ ...base, outgoingStillReturning: false }).isBeatmatched).toBe(true);
  });

  it("does not match tempo without an overlap, or on tiers that do not allow it", () => {
    expect(planAutomixTransition({ ...base, defaultCrossfadeMs: 0 }).isBeatmatched).toBe(false);
    expect(planAutomixTransition({ ...base, tierCapabilities: getTierCapabilities("lightweight_crossfade") }).isBeatmatched).toBe(false);
    expect(planAutomixTransition({ ...base, tierCapabilities: getTierCapabilities("visual_trim") }).isBeatmatched).toBe(true);
  });

  it("counts the extra media the faster incoming track plays in the overlap", () => {
    const plain = planAutomixTransition({ ...base, outgoingStillReturning: true, defaultCrossfadeMs: 4_000 });
    const matched = planAutomixTransition({ ...base, defaultCrossfadeMs: 4_000 });
    expect(plain.incomingFadeEndMs - plain.incomingCueInMs).toBe(4_000);
    expect(matched.incomingFadeEndMs - matched.incomingCueInMs).toBe(Math.round(4_000 * matched.incomingTempoRatio));
  });

  it("rejects a negative return time", () => {
    expect(() => planAutomixTransition({ ...base, tempoReturnMs: -1 })).toThrow("tempoReturnMs must be non-negative");
  });

  it("the item's wall-clock length comes from the same plan", () => {
    const plan = planAutomixTransition({ ...base, defaultCrossfadeMs: 4_000, tempoReturnMs: 10_000 });
    const s = shape(plan.incomingTempoRatio, plan.tempoHoldMs, plan.tempoReturnMs);
    // 60 s of media at the planned speeds takes a little less than 60 s on air because the start is faster.
    expect(wallClockForMediaMs(s, 60_000)).toBeLessThan(60_000);
    expect(mediaAdvanceMs(s, wallClockForMediaMs(s, 60_000))).toBeCloseTo(60_000, 6);
  });
});

describe("drift servo: around the planned rate", () => {
  const input = (actual: number, rate: number, plannedRate?: number) => ({
    engineProfile: "standard" as const,
    expectedPositionMs: mediaMs(10_500),
    actualPositionMs: mediaMs(actual),
    playbackRate: rate,
    sinceLoadMs: 5_000,
    sinceSeekMs: null,
    ...(plannedRate === undefined ? {} : { plannedRate }),
  });

  it("a deck sitting on the planned rate needs no nudge", () => {
    expect(evaluatePlaybackDrift(input(10_500, 1.05, 1.05)).kind).toBe("noop");
    expect(evaluatePlaybackDrift(input(10_500, 1, 1.05))).toMatchObject({ kind: "rate_nudge", playbackRate: 1.05 });
  });

  it("nudges stay within the usual margin of the planned rate, not of 1", () => {
    expect(evaluatePlaybackDrift(input(10_300, 1.05, 1.05))).toMatchObject({ kind: "rate_nudge", playbackRate: 1.07 });
    expect(evaluatePlaybackDrift(input(9_000, 1.05, 1.05))).toMatchObject({ kind: "rate_nudge", playbackRate: 1.08 });
    expect(evaluatePlaybackDrift(input(11_500, 1.05, 1.05))).toMatchObject({ kind: "rate_nudge", playbackRate: 1.02 });
  });

  it("without a planned rate nothing changes", () => {
    expect(evaluatePlaybackDrift(input(10_300, 1))).toEqual(evaluatePlaybackDrift(input(10_300, 1, 1)));
  });

  it("a big drift is still a seek", () => {
    expect(evaluatePlaybackDrift(input(5_000, 1.05, 1.05)).kind).toBe("seek");
  });
});
