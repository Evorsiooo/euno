import { describe, expect, it } from "vitest";
import { arePlayHoursValid, playsAt, type PlayHours } from "../../core";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const hours = (over: Partial<PlayHours> = {}): PlayHours => ({ days: EVERY_DAY, windows: [{ fromMinute: 8 * 60, toMinute: 10 * 60 }], fromDate: null, toDate: null, ...over });
const at = (iso: string): number => Date.parse(iso);

describe("playsAt", () => {
  it("includes the first minute of a window and not the last, on the station's clock", () => {
    // Paris is one hour ahead of UTC in December.
    expect(playsAt(hours(), at("2026-12-21T06:59:59Z"), "Europe/Paris")).toBe(false);
    expect(playsAt(hours(), at("2026-12-21T07:00:00Z"), "Europe/Paris")).toBe(true);
    expect(playsAt(hours(), at("2026-12-21T08:59:59Z"), "Europe/Paris")).toBe(true);
    expect(playsAt(hours(), at("2026-12-21T09:00:00Z"), "Europe/Paris")).toBe(false);
  });

  it("keeps to the chosen weekdays", () => {
    const mondays = hours({ days: [1] });
    expect(playsAt(mondays, at("2026-12-21T09:00:00Z"), "UTC")).toBe(true);
    expect(playsAt(mondays, at("2026-12-22T09:00:00Z"), "UTC")).toBe(false);
  });

  it("gives a window past midnight to the day it started on", () => {
    const night = hours({ days: [1], windows: [{ fromMinute: 22 * 60, toMinute: 2 * 60 }] });
    expect(playsAt(night, at("2026-12-21T23:00:00Z"), "UTC")).toBe(true);
    expect(playsAt(night, at("2026-12-22T01:00:00Z"), "UTC")).toBe(true);
    expect(playsAt(night, at("2026-12-21T01:00:00Z"), "UTC")).toBe(false);
    expect(playsAt(night, at("2026-12-22T23:00:00Z"), "UTC")).toBe(false);
  });

  it("includes both ends of a date range, and no window means the whole day", () => {
    const week = hours({ windows: [], fromDate: "2026-12-21", toDate: "2026-12-22" });
    expect(playsAt(week, at("2026-12-20T23:59:00Z"), "UTC")).toBe(false);
    expect(playsAt(week, at("2026-12-21T00:00:00Z"), "UTC")).toBe(true);
    expect(playsAt(week, at("2026-12-22T23:59:00Z"), "UTC")).toBe(true);
    expect(playsAt(week, at("2026-12-23T00:00:00Z"), "UTC")).toBe(false);
  });
});

describe("arePlayHoursValid", () => {
  it("accepts a normal set and refuses each broken one", () => {
    expect(arePlayHoursValid(hours(), 1)).toBe(true);
    const bad: readonly Partial<PlayHours>[] = [
      { days: [] },
      { days: [1, 1] },
      { days: [7] },
      { windows: [{ fromMinute: 60, toMinute: 60 }] },
      { windows: [{ fromMinute: 1_440, toMinute: 10 }] },
      { windows: [{ fromMinute: 0, toMinute: 1_441 }] },
      { windows: [{ fromMinute: 0.5, toMinute: 10 }] },
      { fromDate: "2026-02-30" },
      { toDate: "soon" },
      { fromDate: "2026-12-22", toDate: "2026-12-21" },
    ];
    for (const over of bad) expect(arePlayHoursValid(hours(over), 5), JSON.stringify(over)).toBe(false);
    expect(arePlayHoursValid(hours({ windows: [{ fromMinute: 0, toMinute: 1 }, { fromMinute: 2, toMinute: 3 }] }), 1)).toBe(false);
  });
});
