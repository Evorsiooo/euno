/**
 * "When it plays" (ux-spec 5.3): the days, hours and dates a playlist is limited to, in the station's wall-clock time.
 * A window includes its first minute and not its last; one that ends at or before it starts runs past midnight and
 * belongs to the day it started on.
 */
import { dayNumber, localPartsAt } from "../schedule/zone";

export interface PlayWindow {
  /** Minutes after midnight, 0 to 1439. */
  readonly fromMinute: number;
  /** Minutes after midnight, 0 to 1440 (end of the day). */
  readonly toMinute: number;
}

export interface PlayHours {
  /** 0 is Sunday. */
  readonly days: readonly number[];
  /** Empty means the whole day. */
  readonly windows: readonly PlayWindow[];
  /** `YYYY-MM-DD`, both ends included; null leaves that end open. */
  readonly fromDate: string | null;
  readonly toDate: string | null;
}

const MINUTES_PER_DAY = 1_440;

const isWhole = (value: number, least: number, most: number): boolean => Number.isInteger(value) && value >= least && value <= most;

function datesAreValid(fromDate: string | null, toDate: string | null): boolean {
  const from = fromDate === null ? -Infinity : dayNumber(fromDate);
  const to = toDate === null ? Infinity : dayNumber(toDate);
  return from !== null && to !== null && from <= to;
}

export function arePlayHoursValid(hours: PlayHours, maxWindows: number): boolean {
  const days = new Set(hours.days);
  return (
    days.size > 0 &&
    days.size === hours.days.length &&
    hours.days.every((day) => isWhole(day, 0, 6)) &&
    hours.windows.length <= maxWindows &&
    hours.windows.every((w) => isWhole(w.fromMinute, 0, MINUTES_PER_DAY - 1) && isWhole(w.toMinute, 0, MINUTES_PER_DAY) && w.fromMinute !== w.toMinute) &&
    datesAreValid(hours.fromDate, hours.toDate)
  );
}

/** Whether a civil day (days since 1970-01-01) is one of the chosen days inside the date range. */
function includesDay(hours: PlayHours, day: number): boolean {
  // 1970-01-01 was a Thursday.
  if (!hours.days.includes((day + 4) % 7)) return false;
  const from = hours.fromDate === null ? null : dayNumber(hours.fromDate);
  const to = hours.toDate === null ? null : dayNumber(hours.toDate);
  return (from === null || day >= from) && (to === null || day <= to);
}

export function playsAt(hours: PlayHours, utcMs: number, timeZone: string): boolean {
  const local = localPartsAt(utcMs, timeZone);
  const day = Date.UTC(local.year, local.month - 1, local.day) / 86_400_000;
  const minute = local.hour * 60 + local.minute;
  if (hours.windows.length === 0) return includesDay(hours, day);
  return hours.windows.some(({ fromMinute, toMinute }) => {
    if (toMinute > fromMinute) return minute >= fromMinute && minute < toMinute && includesDay(hours, day);
    return (minute >= fromMinute && includesDay(hours, day)) || (minute < toMinute && includesDay(hours, day - 1));
  });
}
