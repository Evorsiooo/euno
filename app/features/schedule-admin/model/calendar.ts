import { dateOfDayNumber, dayNumber, dayNumberAt, occurrencesBetween, wallClockToUtc } from "../../../../core";
import type { Show } from "./scheduleApi";

export type View = "day" | "week" | "month";

/** One airing of a show, on the station's calendar. */
export type Airing = { readonly show: Show; readonly date: string; readonly startUtcMs: number; readonly endUtcMs: number };
export type CalendarDay = { readonly day: number; readonly airings: readonly Airing[] };

/** Day number 0 was a Thursday; weeks start on Monday. */
const mondayOf = (day: number): number => day - ((((day + 3) % 7) + 7) % 7);

function monthStart(day: number, months: number): number {
  const date = new Date(`${dateOfDayNumber(day)}T00:00:00Z`);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1) / 86_400_000;
}

/** The days a view shows around `day`, as day numbers. */
export function daysOf(view: View, day: number): readonly number[] {
  if (view === "day") return [day];
  const first = view === "week" ? mondayOf(day) : monthStart(day, 0);
  const count = view === "week" ? 7 : monthStart(day, 1) - first;
  return Array.from({ length: count }, (_, i) => first + i);
}

/** The day the view moves to with Previous (-1) or Next (1). */
export function step(view: View, day: number, direction: 1 | -1): number {
  if (view === "month") return monthStart(day, direction);
  return day + direction * (view === "week" ? 7 : 1);
}

/** Every airing on each of the days (days are in the station's time zone); a show that runs past midnight is on both. */
export function calendar(shows: readonly Show[], timeZone: string, days: readonly number[]): readonly CalendarDay[] {
  const first = days[0] ?? 0;
  const last = days[days.length - 1] ?? first;
  const starts = [...days, last + 1].map((day) => wallClockToUtc(day, 0, timeZone));
  const longest = Math.max(0, ...shows.map((s) => s.durationMinutes));
  const byId = new Map(shows.map((s) => [s.id, s]));
  const found = occurrencesBetween(shows, timeZone, starts[0] ?? 0, starts[days.length] ?? 0, longest);
  return days.map((day, i) => ({
    day,
    airings: found
      .filter((o) => o.startUtcMs < (starts[i + 1] ?? 0) && o.endUtcMs > (starts[i] ?? 0))
      .map((o) => ({ show: byId.get(o.showId) as Show, date: dateOfDayNumber(dayNumberAt(o.startUtcMs, timeZone)), startUtcMs: o.startUtcMs, endUtcMs: o.endUtcMs })),
  }));
}

export function dayOf(date: string): number {
  return dayNumber(date) ?? 0;
}

/** "Monday 21 December" for a day number. */
export function dayLabel(day: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(day * 86_400_000);
}

/** "Mon 21 Dec" for a day number. */
export function shortDayLabel(day: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(day * 86_400_000);
}

/** "December 2026" for a day number. */
export function monthLabel(day: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(day * 86_400_000);
}

/** "08:00 to 09:00" in the station's time zone. */
export function timeRange(startUtcMs: number, endUtcMs: number, timeZone: string): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  return `${time.format(startUtcMs)} to ${time.format(endUtcMs)}`;
}

/** One hour of a day on the station's clock: the airings that start in it and those still running from before. */
export type HourCell = { readonly hour: number; readonly starting: readonly Airing[]; readonly running: readonly Airing[] };

export function hoursOf({ day, airings }: CalendarDay, timeZone: string): readonly HourCell[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const from = wallClockToUtc(day, hour * 60, timeZone);
    const to = hour === 23 ? wallClockToUtc(day + 1, 0, timeZone) : wallClockToUtc(day, (hour + 1) * 60, timeZone);
    return {
      hour,
      starting: airings.filter((a) => a.startUtcMs >= from && a.startUtcMs < to),
      // The first hour also shows a show that started the day before.
      running: airings.filter((a) => a.startUtcMs < from && a.endUtcMs > from),
    };
  });
}

/** "08:00" for an hour of the day. */
export const hourLabel = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;
