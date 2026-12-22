/** "When it plays" on the playlist page (ux-spec 5.3): what the form holds and what is sent. */
import { arePlayHoursValid, type PlayHours } from "../../../../core";

export type HoursForm = {
  /** False is "all the time". */
  readonly limited: boolean;
  /** 0 is Sunday. */
  readonly days: readonly number[];
  readonly windows: readonly { readonly from: string; readonly to: string }[];
  readonly fromDate: string;
  readonly toDate: string;
};

export const WEEK: readonly { readonly day: number; readonly label: string }[] = [
  { day: 1, label: "Monday" },
  { day: 2, label: "Tuesday" },
  { day: 3, label: "Wednesday" },
  { day: 4, label: "Thursday" },
  { day: 5, label: "Friday" },
  { day: 6, label: "Saturday" },
  { day: 0, label: "Sunday" },
];

const EVERY_DAY = WEEK.map((entry) => entry.day);

const timeOf = (minute: number): string => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Minutes after midnight, or -1 for an empty or broken box. */
function minuteOf(time: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match === null ? -1 : Number(match[1]) * 60 + Number(match[2]);
}

export function hoursFormOf(hours: PlayHours | null): HoursForm {
  if (hours === null) return { limited: false, days: EVERY_DAY, windows: [], fromDate: "", toDate: "" };
  return {
    limited: true,
    days: hours.days,
    windows: hours.windows.map((w) => ({ from: timeOf(w.fromMinute), to: timeOf(w.toMinute) })),
    fromDate: hours.fromDate ?? "",
    toDate: hours.toDate ?? "",
  };
}

export function hoursOfForm(form: HoursForm): PlayHours | null {
  if (!form.limited) return null;
  return {
    days: [...form.days].sort((a, b) => a - b),
    windows: form.windows.map((w) => ({ fromMinute: minuteOf(w.from), toMinute: minuteOf(w.to) })),
    fromDate: form.fromDate === "" ? null : form.fromDate,
    toDate: form.toDate === "" ? null : form.toDate,
  };
}

/** What is wrong with what was chosen, or null. */
export function hoursProblem(form: HoursForm, maxWindows: number): string | null {
  const hours = hoursOfForm(form);
  if (hours === null || arePlayHoursValid(hours, maxWindows)) return null;
  if (hours.days.length === 0) return "Choose at least one day.";
  if (hours.windows.length > maxWindows) return `Use at most ${maxWindows} time ranges.`;
  if (hours.windows.some((w) => w.fromMinute < 0 || w.toMinute < 0 || w.fromMinute === w.toMinute)) return "Give each time range a start and a different end.";
  return "Check the dates: the first one cannot be after the last one.";
}

/** Reads the `hours` of a playlist from the server's answer; anything that is not valid reads as "all the time". */
export function hoursFromAnswer(value: unknown): PlayHours | null {
  if (typeof value !== "object" || value === null) return null;
  const hours = value as PlayHours;
  return Array.isArray(hours.days) && Array.isArray(hours.windows) && arePlayHoursValid(hours, hours.windows.length) ? hours : null;
}
