import { arePlayHoursValid, type PlayHours } from "../../../core";

/** Reads the `play_hours_json` column. A row that does not hold valid hours plays all the time. */
export function parsePlayHours(json: string | null): PlayHours | null {
  if (json === null) return null;
  try {
    const value = JSON.parse(json) as PlayHours;
    return arePlayHoursValid(value, value.windows.length) ? value : null;
  } catch {
    return null;
  }
}
