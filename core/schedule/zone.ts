/**
 * Time zone arithmetic for the schedule. A show is set in the station's wall-clock time ("Mondays at 08:00"), so turning
 * that into a real moment needs the zone's rules, including the two days a year the clocks change.
 *
 * Rules (decided 2026-12-16, same as the "compatible" rule of the JavaScript Temporal API):
 * - A wall-clock time that does not exist (the clocks jump forward) is moved later by the length of the jump (02:30 becomes 03:30).
 * - A wall-clock time that happens twice (the clocks go back) starts at the first of the two.
 * - A show's length is real elapsed time, so on a clock-change day it ends at a different wall-clock time than usual.
 */

const DAY_MS = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let format = formatters.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, format);
  }
  return format;
}

/** The local civil date and time at a moment, as numbers. */
export interface LocalParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

export function localPartsAt(utcMs: number, timeZone: string): LocalParts {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return { year: parts.year ?? 1970, month: parts.month ?? 1, day: parts.day ?? 1, hour: parts.hour ?? 0, minute: parts.minute ?? 0 };
}

/** How far the zone's wall clock is ahead of UTC at a moment, in milliseconds (whole minutes). */
export function offsetAt(utcMs: number, timeZone: string): number {
  const local = localPartsAt(utcMs, timeZone);
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  return asUtc - Math.floor(utcMs / 60_000) * 60_000;
}

/** Whole days since 1970-01-01 of a civil date `YYYY-MM-DD`; null when it is not a real calendar date. */
export function dayNumber(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return ms / DAY_MS;
}

/** The civil date `YYYY-MM-DD` of a day number. */
export function dateOfDayNumber(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Minutes after midnight of `HH:MM`; null when it is not a valid time. */
export function minutesOfTime(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match === null ? null : Number(match[1]) * 60 + Number(match[2]);
}

/** The moment a wall-clock time on a civil day happens in a zone (see the rules at the top of this file). */
export function wallClockToUtc(day: number, minutesOfDay: number, timeZone: string): number {
  const asIfUtc = day * DAY_MS + minutesOfDay * 60_000;
  const before = offsetAt(asIfUtc - DAY_MS, timeZone);
  const after = offsetAt(asIfUtc + DAY_MS, timeZone);
  // The same offset a day either side: no clock change nearby, so there is nothing to check.
  if (before === after) return asIfUtc - before;
  const fits = [...new Set([before, after])].map((offset) => asIfUtc - offset).filter((utc) => offsetAt(utc, timeZone) === asIfUtc - utc);
  if (fits.length === 0) return asIfUtc - before;
  return Math.min(...fits);
}

/** The civil day number of a moment in a zone. */
export function dayNumberAt(utcMs: number, timeZone: string): number {
  const local = localPartsAt(utcMs, timeZone);
  return Date.UTC(local.year, local.month - 1, local.day) / DAY_MS;
}
