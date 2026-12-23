import { dayNumberAt } from "../../../core";

/**
 * "08:00 to 09:00" in a time zone. Listed under a later day than the one it starts on (`day`, as a day number), a show
 * that runs past midnight reads "until 01:00", so it does not look as if it starts again.
 */
export function timeRange(startUtcMs: number, endUtcMs: number, timeZone: string, day?: number): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  if (day !== undefined && dayNumberAt(startUtcMs, timeZone) < day) return `until ${time.format(endUtcMs)}`;
  return `${time.format(startUtcMs)} to ${time.format(endUtcMs)}`;
}
