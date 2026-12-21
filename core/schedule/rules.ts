import { dayNumber, dayNumberAt, minutesOfTime, wallClockToUtc } from "./zone";

/** How a show repeats. */
export type ShowRepeat = "none" | "weekly" | "biweekly";

/**
 * One show as the admin sets it: a first local date, a wall-clock start time, a length, and how it repeats. Dates are
 * civil dates in the station's time zone (`YYYY-MM-DD`), the time is `HH:MM`.
 */
export interface ShowRule {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** Account ids of the DJs. */
  readonly djIds: readonly string[];
  readonly startDate: string;
  readonly startTime: string;
  readonly durationMinutes: number;
  readonly repeat: ShowRepeat;
  /** Last local date an occurrence may start on (inclusive), or null for no end. */
  readonly untilDate: string | null;
  /** Local dates whose occurrence is skipped. */
  readonly skipDates: readonly string[];
}

/** One real airing of a show. */
export interface ShowOccurrence {
  readonly showId: string;
  readonly startUtcMs: number;
  readonly endUtcMs: number;
}

const DAY_MS = 86_400_000;
const STEP_DAYS: Record<ShowRepeat, number> = { none: 0, weekly: 7, biweekly: 14 };

/** The ways a rule can be wrong, so a caller can tell the person what to fix. */
export type RuleProblem = "date" | "time" | "length" | "until" | "skip";

/** What a rule must satisfy; the limit comes from the admin's settings. */
export interface RuleLimits {
  readonly minDurationMinutes: number;
  readonly maxDurationMinutes: number;
}

export function checkRule(rule: Omit<ShowRule, "id" | "title" | "description" | "djIds">, limits: RuleLimits): RuleProblem | null {
  const start = dayNumber(rule.startDate);
  if (start === null) return "date";
  if (minutesOfTime(rule.startTime) === null) return "time";
  if (!Number.isInteger(rule.durationMinutes) || rule.durationMinutes < limits.minDurationMinutes || rule.durationMinutes > limits.maxDurationMinutes) return "length";
  if (rule.untilDate !== null) {
    const until = dayNumber(rule.untilDate);
    if (until === null || until < start || rule.repeat === "none") return "until";
  }
  if (rule.skipDates.some((date) => dayNumber(date) === null)) return "skip";
  return null;
}

/** Local day numbers on which the rule starts an occurrence, between two day numbers (inclusive). */
function startDays(rule: ShowRule, fromDay: number, toDay: number): number[] {
  const first = dayNumber(rule.startDate);
  if (first === null) return [];
  const step = STEP_DAYS[rule.repeat];
  const until = rule.untilDate === null ? Number.POSITIVE_INFINITY : (dayNumber(rule.untilDate) ?? first);
  const skipped = new Set(rule.skipDates.map(dayNumber));
  const last = Math.min(toDay, until);
  const days: number[] = [];
  if (step === 0) {
    if (first >= fromDay && first <= toDay && !skipped.has(first)) days.push(first);
    return days;
  }
  for (let day = first + Math.max(0, Math.ceil((fromDay - first) / step)) * step; day <= last; day += step) {
    if (!skipped.has(day)) days.push(day);
  }
  return days;
}

function occurrenceOn(rule: ShowRule, day: number, timeZone: string): ShowOccurrence {
  const startUtcMs = wallClockToUtc(day, minutesOfTime(rule.startTime) ?? 0, timeZone);
  return { showId: rule.id, startUtcMs, endUtcMs: startUtcMs + rule.durationMinutes * 60_000 };
}

/**
 * Every occurrence that is on air at some moment in `[fromUtcMs, toUtcMs)`, sorted by start. `maxDurationMinutes` is the
 * longest show the station allows; it bounds how far back a show that started earlier can still be on air.
 */
export function occurrencesBetween(
  rules: readonly ShowRule[],
  timeZone: string,
  fromUtcMs: number,
  toUtcMs: number,
  maxDurationMinutes: number,
): readonly ShowOccurrence[] {
  const slackDays = Math.ceil(maxDurationMinutes / 1_440) + 2;
  const fromDay = Math.floor(fromUtcMs / DAY_MS) - slackDays;
  const toDay = Math.floor(toUtcMs / DAY_MS) + 1;
  const found: ShowOccurrence[] = [];
  for (const rule of rules) {
    for (const day of startDays(rule, fromDay, toDay)) {
      const occurrence = occurrenceOn(rule, day, timeZone);
      if (occurrence.endUtcMs > fromUtcMs && occurrence.startUtcMs < toUtcMs) found.push(occurrence);
    }
  }
  return found.sort((a, b) => a.startUtcMs - b.startUtcMs || a.showId.localeCompare(b.showId));
}

/** The first moment of the station's local day that contains `utcMs`. */
export function startOfLocalDay(utcMs: number, timeZone: string): number {
  return wallClockToUtc(dayNumberAt(utcMs, timeZone), 0, timeZone);
}

/** A show that overlaps another one. */
export interface ScheduleConflict {
  readonly showId: string;
  readonly startUtcMs: number;
}

/** How far apart two wall-clock readings and the real time between them can drift around a clock change. */
const CLOCK_CHANGE_SLACK_MINUTES = 180;

/**
 * A cheap test on weekday and wall-clock time alone. Every airing of a show falls on its first weekday, so false means no
 * airing of the one can ever overlap an airing of the other, and no dates or time zone work are needed.
 */
function mayOverlap(a: ShowRule, b: ShowRule): boolean {
  const weekMinute = (show: ShowRule) => (dayNumber(show.startDate) ?? 0) * 1_440 + (minutesOfTime(show.startTime) ?? 0);
  const week = 7 * 1_440;
  const after = (((weekMinute(b) - weekMinute(a)) % week) + week) % week;
  return after < a.durationMinutes + CLOCK_CHANGE_SLACK_MINUTES || week - after < b.durationMinutes + CLOCK_CHANGE_SLACK_MINUTES;
}

/**
 * Finds the earliest overlap between `candidate` and the other rules. Each pair is compared from the latest of both first
 * days and today (`todayDay`, a local day number) for `horizonDays` days, so an old repeating show is still checked
 * against what is ahead, and a show booked far in the future is still found. A repeating show is compared day by day, so
 * a clash that only appears around a clock change is found (a clash that first appears beyond the horizon is not looked
 * for). Rules with the candidate's own id are ignored.
 */
export function findConflict(
  candidate: ShowRule,
  others: readonly ShowRule[],
  timeZone: string,
  horizonDays: number,
  maxDurationMinutes: number,
  todayDay: number,
): ScheduleConflict | null {
  const first = dayNumber(candidate.startDate);
  if (first === null) return null;
  const reach = Math.ceil(maxDurationMinutes / 1_440) + 1;
  const own = new Map<number, ShowOccurrence>();
  const mineOn = (day: number): ShowOccurrence => {
    const known = own.get(day) ?? occurrenceOn(candidate, day, timeZone);
    own.set(day, known);
    return known;
  };
  let best: ScheduleConflict | null = null;
  for (const other of others) {
    if (other.id === candidate.id || !mayOverlap(candidate, other)) continue;
    const from = Math.max(first, dayNumber(other.startDate) ?? first, todayDay);
    for (const day of startDays(candidate, from - reach, from + horizonDays)) {
      // Only days near one of the other show's days need the (costly) time zone conversion.
      const theirs = startDays(other, day - reach, day + reach)
        .map((otherDay) => occurrenceOn(other, otherDay, timeZone))
        .find((o) => mineOn(day).startUtcMs < o.endUtcMs && o.startUtcMs < mineOn(day).endUtcMs);
      if (theirs === undefined) continue;
      if (best === null || theirs.startUtcMs < best.startUtcMs) best = { showId: other.id, startUtcMs: theirs.startUtcMs };
      break;
    }
  }
  return best;
}

/** Whether the rule starts an airing on that local date. */
export function airsOn(rule: ShowRule, date: string): boolean {
  const day = dayNumber(date);
  return day !== null && startDays(rule, day, day).length === 1;
}

/** The show on air at a moment, if any (the earliest start wins when the data holds an overlap). */
export function onAirAt(occurrences: readonly ShowOccurrence[], utcMs: number): ShowOccurrence | null {
  return occurrences.find((o) => o.startUtcMs <= utcMs && utcMs < o.endUtcMs) ?? null;
}
