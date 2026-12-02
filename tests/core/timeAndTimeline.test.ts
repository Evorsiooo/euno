import { describe, expect, it } from "vitest";
import { mediaMs, monoMs, parseScheduledTimeline, utcMs } from "../../core";
import { itemAfter, itemAt, expectedPosition, overlapBetween } from "../../core/playback/timeline";
import { earliestMono, laterMono, mediaPlus, monoAtUtc, monoPlus, utcAt, utcPlus } from "../../core/clock/time";
import { makeItem, SERVER_OFFSET_MS } from "./support/playbackSim";

describe("core/clock/time", () => {
  it("rejects non-finite values and negative media positions at the edge", () => {
    expect(() => monoMs(Number.NaN)).toThrow("monotonic time must be a finite number");
    expect(() => utcMs(Number.POSITIVE_INFINITY)).toThrow("UTC time must be a finite number");
    expect(() => mediaMs(-1)).toThrow("media position must be non-negative");
    expect(() => mediaMs(Number.NaN)).toThrow("media position must be a finite number");
    expect(monoMs(10.6)).toBe(11);
    expect(mediaMs(0)).toBe(0);
  });

  it("does clock arithmetic without mixing clocks", () => {
    expect(monoPlus(monoMs(5), 3)).toBe(8);
    expect(utcPlus(utcMs(5), 3)).toBe(8);
    expect(mediaPlus(mediaMs(5), -9)).toBe(0);
    expect(laterMono(monoMs(1), monoMs(2))).toBe(2);
    expect(laterMono(monoMs(2), monoMs(1))).toBe(2);
    expect(earliestMono([null, monoMs(9), monoMs(4), null])).toBe(4);
    expect(earliestMono([null])).toBeNull();
    const anchor = { utc: utcMs(1_000), atMono: monoMs(50) };
    expect(utcAt(anchor, monoMs(80))).toBe(1_030);
    expect(monoAtUtc(anchor, utcMs(1_030))).toBe(80);
  });
});

describe("core/playback/timeline", () => {
  it("drops items with bad numbers and counts them, and sorts the rest", () => {
    const parsed = parseScheduledTimeline([
      makeItem("late", 500, 100),
      makeItem("early", 100, 100),
      makeItem("bad-duration", 0, 0),
      makeItem("bad-cue", 0, 10, { cueInMs: -1 }),
      makeItem("bad-start", Number.NaN, 10),
      makeItem("bad-lufs", 0, 10, { integratedLufs: Number.NaN }),
      makeItem("bad-peak", 0, 10, { truePeakDb: Number.NaN }),
      makeItem("", 0, 10),
      { ...makeItem("no-url", 0, 10), mediaUrl: "" },
    ]);
    expect(parsed.items.map((i) => i.itemId)).toEqual(["early", "late"]);
    expect(parsed.rejected).toBe(7);
  });

  it("orders items with the same start by id", () => {
    const parsed = parseScheduledTimeline([makeItem("b", 0, 10), makeItem("a", 0, 10), makeItem("c", 0, 10)]);
    expect(parsed.items.map((i) => i.itemId)).toEqual(["a", "b", "c"]);
  });

  it("finds the item on air, the next item and the position inside an item", () => {
    const { items } = parseScheduledTimeline([makeItem("a", 0, 1_100, { cueInMs: 500 }), makeItem("b", 1_000, 1_000)]);
    const at = (offset: number) => utcMs(SERVER_OFFSET_MS + offset);
    expect(itemAt(items, at(-1))).toBeNull();
    expect(itemAt(items, at(0))?.itemId).toBe("a");
    expect(itemAt(items, at(999))?.itemId).toBe("a");
    expect(itemAt(items, at(1_000))?.itemId).toBe("b");
    expect(itemAt(items, at(2_000))).toBeNull();
    const [a, b] = items;
    if (a === undefined || b === undefined) {
      throw new Error("fixture");
    }
    expect(itemAfter(items, a)?.itemId).toBe("b");
    expect(itemAfter(items, b)).toBeNull();
    expect(overlapBetween(a, b)).toBe(100);
    expect(expectedPosition(a, at(-50))).toBe(500);
    expect(expectedPosition(a, at(300))).toBe(800);
    expect(expectedPosition(a, at(5_000))).toBe(1_600);
  });

  it("drops a repeated item id, keeping the first", () => {
    const parsed = parseScheduledTimeline([makeItem("a", 0, 1_000), makeItem("a", 5_000, 1_000), makeItem("b", 1_000, 1_000)]);
    expect(parsed.items.map((item) => item.itemId)).toEqual(["a", "b"]);
    expect(parsed.rejected).toBe(1);
  });
});
