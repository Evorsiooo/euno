import { dateOfDayNumber, dayNumber, dayNumberAt, occurrencesBetween, offsetAt, wallClockToUtc } from "../../../../core";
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

/** An airing cut to one day, in minutes after midnight on the station's clock. */
export type Block = { readonly airing: Airing; readonly startMin: number; readonly endMin: number };

export function blocksOf({ day, airings }: CalendarDay, timeZone: string): readonly Block[] {
  const minuteOf = (utcMs: number) => Math.round((utcMs + offsetAt(utcMs, timeZone) - day * 86_400_000) / 60_000);
  return airings.map((airing) => ({ airing, startMin: Math.max(0, minuteOf(airing.startUtcMs)), endMin: Math.min(24 * 60, minuteOf(airing.endUtcMs)) }));
}

/** The hours the timetable shows: 07:00 to 23:00, wider when a show is earlier or later, so a usual week needs no scrolling. */
export function hourRange(blocks: readonly Block[]): { readonly first: number; readonly last: number } {
  return {
    first: Math.min(7, ...blocks.map((b) => Math.floor(b.startMin / 60))),
    last: Math.max(23, ...blocks.map((b) => Math.ceil(b.endMin / 60))),
  };
}

/** "08:00" for an hour of the day. */
export const hourLabel = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;

const part = (day: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(day * 86_400_000);

/** The heading of a calendar view, short: "Monday 21 December", "21 to 27 Dec", "28 Dec to 3 Jan" or "December 2026". */
export function rangeLabel(view: View, days: readonly number[]): string {
  const first = days[0] ?? 0;
  const last = days[days.length - 1] ?? first;
  if (view === "day") return dayLabel(first);
  if (view === "month") return monthLabel(first);
  const sameMonth = part(first, { month: "short" }) === part(last, { month: "short" });
  return `${part(first, sameMonth ? { day: "numeric" } : { day: "numeric", month: "short" })} to ${part(last, { day: "numeric", month: "short" })}`;
}

/** What is on air at `nowMs` and what comes after it, looking a week ahead. */
export function nowAndNext(shows: readonly Show[], timeZone: string, nowMs: number): { readonly current: Airing | null; readonly next: Airing | null } {
  const today = dayNumberAt(nowMs, timeZone);
  const airings = calendar(shows, timeZone, Array.from({ length: 8 }, (_, i) => today + i)).flatMap((d) => d.airings);
  return {
    current: airings.find((a) => a.startUtcMs <= nowMs && nowMs < a.endUtcMs) ?? null,
    next: airings.find((a) => a.startUtcMs > nowMs) ?? null,
  };
}
