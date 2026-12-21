import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkRule, dateOfDayNumber, dayNumber, findConflict, occurrencesBetween, onAirAt, startOfLocalDay, wallClockToUtc, type ShowRule } from "../../core";

const PARIS = "Europe/Paris";
const day = (date: string): number => dayNumber(date) ?? Number.NaN;
const iso = (ms: number): string => new Date(ms).toISOString();
const rule = (extra: Partial<ShowRule> & { id: string }): ShowRule => ({
  title: "Show",
  description: "",
  djIds: [],
  startDate: "2026-03-02",
  startTime: "08:00",
  durationMinutes: 60,
  repeat: "weekly",
  untilDate: null,
  skipDates: [],
  ...extra,
});

describe("wallClockToUtc", () => {
  it("uses the winter and summer offset of the zone", () => {
    expect(iso(wallClockToUtc(day("2026-01-15"), 8 * 60, PARIS))).toBe("2026-01-15T07:00:00.000Z");
    expect(iso(wallClockToUtc(day("2026-07-15"), 8 * 60, PARIS))).toBe("2026-07-15T06:00:00.000Z");
  });
  it("moves a time that does not exist later by the length of the jump", () => {
    expect(iso(wallClockToUtc(day("2026-03-29"), 2 * 60 + 30, PARIS))).toBe("2026-03-29T01:30:00.000Z");
  });
  it("takes the first of a time that happens twice", () => {
    expect(iso(wallClockToUtc(day("2026-10-25"), 2 * 60 + 30, PARIS))).toBe("2026-10-25T00:30:00.000Z");
  });
  it("handles a zone with a half-hour offset and a zone without clock changes", () => {
    expect(iso(wallClockToUtc(day("2026-01-15"), 8 * 60, "Asia/Kolkata"))).toBe("2026-01-15T02:30:00.000Z");
    expect(iso(wallClockToUtc(day("2026-07-15"), 8 * 60, "UTC"))).toBe("2026-07-15T08:00:00.000Z");
  });
  it("handles a southern zone whose clocks change in the other months", () => {
    expect(iso(wallClockToUtc(day("2026-01-15"), 8 * 60, "Australia/Sydney"))).toBe("2026-01-14T21:00:00.000Z");
    expect(iso(wallClockToUtc(day("2026-07-15"), 8 * 60, "Australia/Sydney"))).toBe("2026-07-14T22:00:00.000Z");
  });
});

describe("occurrencesBetween", () => {
  const week = (from: string, days: number) => [Date.parse(from), Date.parse(from) + days * 86_400_000] as const;

  it("keeps a weekly show at the same wall-clock time across a clock change", () => {
    const [from, to] = week("2026-03-20T00:00:00Z", 21);
    const starts = occurrencesBetween([rule({ id: "a" })], PARIS, from, to, 1_440).map((o) => iso(o.startUtcMs));
    expect(starts).toEqual(["2026-03-23T07:00:00.000Z", "2026-03-30T06:00:00.000Z", "2026-04-06T06:00:00.000Z"]);
  });
  it("runs a biweekly show every second week", () => {
    const [from, to] = week("2026-03-01T00:00:00Z", 35);
    const starts = occurrencesBetween([rule({ id: "a", repeat: "biweekly" })], PARIS, from, to, 1_440).map((o) => o.startUtcMs);
    expect(starts).toHaveLength(3);
    expect(starts[1]! - starts[0]!).toBeGreaterThan(13 * 86_400_000);
  });
  it("gives a one-off show once and skips listed dates and dates after the end", () => {
    const [from, to] = week("2026-03-01T00:00:00Z", 60);
    expect(occurrencesBetween([rule({ id: "a", repeat: "none" })], PARIS, from, to, 1_440)).toHaveLength(1);
    const skipped = rule({ id: "a", skipDates: ["2026-03-09"], untilDate: "2026-03-23" });
    expect(occurrencesBetween([skipped], PARIS, from, to, 1_440).map((o) => iso(o.startUtcMs).slice(0, 10))).toEqual(["2026-03-02", "2026-03-16", "2026-03-23"]);
  });
  it("includes a show that began before the window and is still on air", () => {
    const late = rule({ id: "a", startTime: "23:30", durationMinutes: 120, repeat: "none", startDate: "2026-06-01" });
    const from = Date.parse("2026-06-01T22:30:00Z");
    expect(occurrencesBetween([late], PARIS, from, from + 3_600_000, 1_440)).toHaveLength(1);
  });
  it("gives a show its real length on a clock-change day", () => {
    const night = rule({ id: "a", startDate: "2026-03-29", startTime: "01:00", durationMinutes: 120, repeat: "none" });
    const [o] = occurrencesBetween([night], PARIS, Date.parse("2026-03-28T00:00:00Z"), Date.parse("2026-03-30T00:00:00Z"), 1_440);
    expect(iso(o!.startUtcMs)).toBe("2026-03-29T00:00:00.000Z");
    expect(iso(o!.endUtcMs)).toBe("2026-03-29T02:00:00.000Z");
  });
  it("finds what is on air now", () => {
    const list = occurrencesBetween([rule({ id: "a" })], PARIS, Date.parse("2026-03-02T00:00:00Z"), Date.parse("2026-03-03T00:00:00Z"), 1_440);
    expect(onAirAt(list, Date.parse("2026-03-02T07:30:00Z"))?.showId).toBe("a");
    expect(onAirAt(list, Date.parse("2026-03-02T08:30:00Z"))).toBeNull();
  });
  it("finds the start of the local day", () => {
    expect(iso(startOfLocalDay(Date.parse("2026-03-29T12:00:00Z"), PARIS))).toBe("2026-03-28T23:00:00.000Z");
  });
});

describe("findConflict", () => {
  const TODAY = day("2026-03-01");
  it("finds a clash with an old repeating show whose first day is further back than the horizon", () => {
    const old = rule({ id: "a", repeat: "weekly", startDate: "2024-01-01" });
    const ahead = rule({ id: "b", startDate: "2026-03-02" });
    expect(findConflict(old, [ahead], PARIS, 400, 1_440, TODAY)?.showId).toBe("b");
    expect(findConflict(ahead, [old], PARIS, 400, 1_440, TODAY)?.showId).toBe("a");
  });
  it("finds a clash with a show booked further out than the horizon, in either order", () => {
    const weekly = rule({ id: "a", repeat: "weekly", startDate: "2026-03-02" });
    const far = rule({ id: "b", startDate: "2027-06-07" });
    expect(findConflict(weekly, [far], PARIS, 400, 1_440, TODAY)?.showId).toBe("b");
    expect(findConflict(far, [weekly], PARIS, 400, 1_440, TODAY)?.showId).toBe("a");
  });
  it("refuses a plain overlap and names the other show", () => {
    const other = rule({ id: "b", startTime: "08:30" });
    expect(findConflict(rule({ id: "a" }), [other], PARIS, 400, 1_440, TODAY)?.showId).toBe("b");
  });
  it("allows back-to-back shows", () => {
    expect(findConflict(rule({ id: "a" }), [rule({ id: "b", startTime: "09:00" })], PARIS, 400, 1_440, TODAY)).toBeNull();
  });
  it("allows the same slot on different weeks of a biweekly pair", () => {
    const a = rule({ id: "a", repeat: "biweekly" });
    const b = rule({ id: "b", repeat: "biweekly", startDate: "2026-03-09" });
    expect(findConflict(a, [b], PARIS, 400, 1_440, TODAY)).toBeNull();
    expect(findConflict(a, [rule({ id: "c", repeat: "weekly" })], PARIS, 400, 1_440, TODAY)?.showId).toBe("c");
  });
  it("catches an overnight show that runs into the next morning", () => {
    const night = rule({ id: "a", startTime: "23:00", durationMinutes: 180, startDate: "2026-03-02" });
    const morning = rule({ id: "b", startTime: "01:00", startDate: "2026-03-03" });
    expect(findConflict(night, [morning], PARIS, 400, 1_440, TODAY)?.showId).toBe("b");
  });
  it("ignores the rule's own id and skipped or ended days", () => {
    const a = rule({ id: "a" });
    expect(findConflict(a, [a], PARIS, 400, 1_440, TODAY)).toBeNull();
    expect(findConflict(a, [rule({ id: "b", skipDates: ["2026-03-02"], untilDate: "2026-03-02" })], PARIS, 400, 1_440, TODAY)).toBeNull();
    expect(findConflict(a, [rule({ id: "b", untilDate: "2026-03-09" })], PARIS, 400, 1_440, TODAY)?.showId).toBe("b");
  });
  it("finds a clash that only appears after a clock change", () => {
    // 01:30 to 03:30 on the night the clocks jump is 1 real hour, so a 03:00 show on a later weekly copy never clashes,
    // but a one-off 02:30 show on that night does: its start moves to 03:30 local and the other show runs to 03:30.
    const a = rule({ id: "a", startDate: "2026-03-22", startTime: "01:30", durationMinutes: 120, repeat: "weekly" });
    const b = rule({ id: "b", startDate: "2026-03-29", startTime: "02:30", durationMinutes: 30, repeat: "none" });
    expect(findConflict(b, [a], PARIS, 400, 1_440, TODAY)?.showId).toBe("a");
  });
  it("agrees with a brute-force comparison of expanded occurrences", () => {
    const arb = fc.record({
      offset: fc.integer({ min: 0, max: 20 }),
      time: fc.integer({ min: 0, max: 23 }),
      length: fc.integer({ min: 15, max: 600 }),
      repeat: fc.constantFrom<"none" | "weekly" | "biweekly">("none", "weekly", "biweekly"),
    });
    const make = (id: string, v: { offset: number; time: number; length: number; repeat: "none" | "weekly" | "biweekly" }) =>
      rule({ id, startDate: dateOfDayNumber(day("2026-03-20") + v.offset), startTime: `${String(v.time).padStart(2, "0")}:00`, durationMinutes: v.length, repeat: v.repeat });
    fc.assert(
      fc.property(arb, arb, (x, y) => {
        const a = make("a", x);
        const b = make("b", y);
        const found = findConflict(a, [b], PARIS, 120, 1_440, TODAY) !== null;
        const from = Date.parse(a.startDate) - 3 * 86_400_000;
        const list = occurrencesBetween([a, b], PARIS, from, from + 200 * 86_400_000, 1_440);
        const mine = list.filter((o) => o.showId === "a" && o.startUtcMs < Date.parse(a.startDate) + 121 * 86_400_000);
        const theirs = list.filter((o) => o.showId === "b");
        const brute = mine.some((m) => theirs.some((t) => m.startUtcMs < t.endUtcMs && t.startUtcMs < m.endUtcMs));
        return found === brute;
      }),
      { numRuns: 200 },
    );
  });
});

describe("checkRule", () => {
  const limits = { minDurationMinutes: 1, maxDurationMinutes: 1_440 };
  const base = { startDate: "2026-03-02", startTime: "08:00", durationMinutes: 60, repeat: "weekly" as const, untilDate: null, skipDates: [] };
  it("accepts a good rule and names what is wrong otherwise", () => {
    expect(checkRule(base, limits)).toBeNull();
    expect(checkRule({ ...base, startDate: "2026-02-30" }, limits)).toBe("date");
    expect(checkRule({ ...base, startTime: "24:00" }, limits)).toBe("time");
    expect(checkRule({ ...base, durationMinutes: 0 }, limits)).toBe("length");
    expect(checkRule({ ...base, durationMinutes: 1_441 }, limits)).toBe("length");
    expect(checkRule({ ...base, untilDate: "2026-03-01" }, limits)).toBe("until");
    expect(checkRule({ ...base, repeat: "none", untilDate: "2026-03-09" }, limits)).toBe("until");
    expect(checkRule({ ...base, skipDates: ["nope"] }, limits)).toBe("skip");
  });
});
