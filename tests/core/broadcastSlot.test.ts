import { describe, expect, it } from "vitest";
import { nextSlot, onSameShow, type ShowRule } from "../../core";

const at = (time: string) => Date.parse(`2026-03-02T${time}:00Z`);
const show = (id: string, startTime: string, durationMinutes: number, djIds: readonly string[]): ShowRule => ({
  id, title: id, description: "", djIds, startDate: "2026-03-02", startTime, durationMinutes, repeat: "none", untilDate: null, skipDates: [],
});
const RULES = { earlyStartMinutes: 15, lateFinishMinutes: 15, maxDurationMinutes: 1_440, horizonDays: 30 };
const slot = (shows: readonly ShowRule[], who: string, time: string) => nextSlot(shows, "UTC", who, at(time), RULES);

describe("broadcast slot", () => {
  const lone = [show("noon", "12:00", 60, ["ada"])];

  it("opens early, stays open late, and then there is nothing", () => {
    expect(slot(lone, "ada", "09:00")).toMatchObject({ showId: "noon", opensAtUtcMs: at("11:45"), closesAtUtcMs: at("13:15") });
    expect(slot(lone, "ada", "13:14")?.showId).toBe("noon");
    expect(slot(lone, "ada", "13:15")).toBeNull();
  });

  it("is nobody else's", () => {
    expect(slot(lone, "bo", "12:30")).toBeNull();
  });

  it("never reaches into another show", () => {
    const shows = [show("before", "11:00", 55, ["bo"]), show("mine", "12:00", 60, ["ada"]), show("after", "13:05", 60, ["bo"])];
    expect(slot(shows, "ada", "09:00")).toMatchObject({ opensAtUtcMs: at("11:55"), closesAtUtcMs: at("13:05") });
    const tight = [show("before", "11:00", 60, ["bo"]), show("mine", "12:00", 60, ["ada"]), show("after", "13:00", 60, ["bo"])];
    expect(slot(tight, "ada", "09:00")).toMatchObject({ opensAtUtcMs: at("12:00"), closesAtUtcMs: at("13:00") });
  });

  it("counts a co-host only for the host's own show", () => {
    const shows = [show("first", "11:00", 60, ["ada"]), show("second", "12:00", 60, ["bo", "cy"])];
    const same = (who: string, host: string, time: string) => onSameShow(shows, "UTC", who, host, at(time), RULES);
    expect(same("cy", "bo", "12:30")).toBe(true);
    expect(same("cy", "bo", "13:10")).toBe(true);
    expect(same("ada", "bo", "12:05")).toBe(false);
    // An admin hosting with nothing of the person's on air.
    expect(same("cy", "root", "11:50")).toBe(false);
    expect(same("cy", "root", "12:05")).toBe(true);
  });

  it("runs on across the person's own back-to-back shows", () => {
    const touching = [show("one", "12:00", 60, ["ada"]), show("two", "13:00", 60, ["ada"])];
    expect(slot(touching, "ada", "12:50")).toMatchObject({ endUtcMs: at("14:00"), closesAtUtcMs: at("14:15") });
    const shows = [show("one", "12:00", 60, ["ada"]), show("two", "13:00", 60, ["ada"])];
    expect(slot(shows, "ada", "13:05")?.closesAtUtcMs).toBe(at("14:15"));
    expect(slot(shows, "ada", "13:20")?.showId).toBe("two");
  });
});
