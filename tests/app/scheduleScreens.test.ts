import { describe, expect, it } from "vitest";
import { calendar, daysOf, dayOf, step } from "../../app/features/schedule-admin/model/calendar";
import { bodyOf, failureOf, formOf, formProblem, newForm, scheduleFromAnswer } from "../../app/features/schedule-admin/model/scheduleApi";
import { timeRange } from "../../app/shared/ui/time-range";
import { scheduleFromAnswer as publicFromAnswer, weekFrom } from "../../app/features/schedule-public/model/publicSchedule";

const stored = { id: "a", title: "Night", description: "", djs: [{ id: "u", username: "sam" }], startDate: "2026-12-21", startTime: "23:00", durationMinutes: 120, repeat: "weekly", untilDate: null, skipDates: [], playlistId: "p" };
const shows = scheduleFromAnswer({ timeZone: "Europe/Paris", shows: [stored], people: [] })?.shows ?? [];

describe("admin schedule model", () => {
  it("lays airings on the station's days", () => {
    const week = calendar(shows, "Europe/Paris", daysOf("week", dayOf("2026-12-23")));
    expect(week).toHaveLength(7);
    expect(week[0]?.airings.map((a) => a.date)).toEqual(["2026-12-21"]);
    expect(week[0]?.airings[0]?.startUtcMs).toBe(Date.parse("2026-12-21T22:00:00Z"));
    // A show that runs past midnight is on the next day too, and still names the day it started.
    expect(week[1]?.airings.map((a) => a.date)).toEqual(["2026-12-21"]);
    expect(week[2]?.airings).toEqual([]);
  });

  it("moves by day, week and month", () => {
    const day = dayOf("2026-12-21");
    expect(step("day", day, 1)).toBe(dayOf("2026-12-22"));
    expect(step("week", day, -1)).toBe(dayOf("2026-12-14"));
    expect(step("month", day, 1)).toBe(dayOf("2027-01-01"));
    expect(daysOf("month", day)).toHaveLength(31);
  });

  it("keeps every saved field when a show is saved again", () => {
    const show = shows[0];
    if (show === undefined) throw new Error("no show");
    expect(bodyOf(formOf(show), show.id)).toMatchObject({ playlistId: "p", djIds: ["u"], startTime: "23:00", durationMinutes: 120, repeat: "weekly" });
  });

  it("names what was typed wrong", () => {
    expect(formProblem(newForm("2026-12-21"))?.field).toBe("title");
    expect(formProblem({ ...newForm("2026-12-21"), title: "x", time: "10:00", length: "0" })?.field).toBe("length");
    expect(formProblem({ ...newForm("2026-12-21"), title: "x", time: "10:00", repeat: "weekly", until: "2026-12-01" })?.field).toBe("until");
  });

  it("reads an overlap answer", () => {
    const reply = { status: 409, body: { ok: false, error: { code: "SCHEDULE_CONFLICT" }, conflict: { showId: "a", title: "Night", startUtcMs: 5 } } };
    expect(failureOf(reply)).toEqual({ kind: "conflict", title: "Night", startUtcMs: 5 });
    expect(failureOf(null)).toEqual({ kind: "unavailable" });
  });
});

describe("a show that runs past midnight", () => {
  const start = Date.parse("2026-12-23T22:30:00Z");
  const end = Date.parse("2026-12-24T00:00:00Z");

  it("reads as a range on its first day and as an end on the next", () => {
    expect(timeRange(start, end, "Europe/Paris", dayOf("2026-12-23"))).toBe("23:30 to 01:00");
    expect(timeRange(start, end, "Europe/Paris", dayOf("2026-12-24"))).toBe("until 01:00");
    // The day is the one in the zone shown: in UTC this show is all on the 23rd.
    expect(timeRange(start, end, "UTC", dayOf("2026-12-23"))).toBe("22:30 to 00:00");
  });
});

describe("public schedule model", () => {
  const show = (start: string, end: string) => ({ showId: start, title: "t", description: "", hosts: [], artworkUrl: null, startUtcMs: Date.parse(start), endUtcMs: Date.parse(end) });

  it("lists a show that began yesterday and is still on under today", () => {
    const week = weekFrom([show("2026-12-20T23:00:00Z", "2026-12-21T02:00:00Z")], Date.parse("2026-12-21T01:00:00Z"), "UTC", Date.parse("2026-12-24T00:00:00Z"));
    // Days the answer does not cover are not shown as empty.
    expect(week).toHaveLength(3);
    expect(week[0]?.shows).toHaveLength(1);
  });

  it("does not believe an old server time from a cached answer", () => {
    expect(publicFromAnswer({ serverTimeUtcMs: 1_000, toUtcMs: 2_000, shows: [] }, 60_000)?.clockOffsetMs).toBe(0);
    expect(publicFromAnswer({ serverTimeUtcMs: 1_000, toUtcMs: 2_000, shows: [{}] }, 0)).toBeNull();
  });
});
