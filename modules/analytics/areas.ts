/**
 * The only thing known about where a listener is: the first part of the browser's time zone name and the hour offset.
 * Both come from the listener's own device; no address is looked up.
 */
export const AREAS = ["Africa", "America", "Antarctica", "Asia", "Atlantic", "Australia", "Europe", "Indian", "Pacific", "Other"] as const;

export type Area = (typeof AREAS)[number];

export function areaOf(timeZone: string): Area {
  const first = timeZone.split("/")[0];
  return AREAS.find((area) => area === first) ?? "Other";
}

/** UTC offsets in use run from -12 to +14 hours. Half and quarter hours are rounded. */
export const MIN_OFFSET_HOURS = -12;
export const MAX_OFFSET_HOURS = 14;

/** `minutesBehind` is what `Date.prototype.getTimezoneOffset` gives: positive west of UTC. */
export function offsetHours(minutesBehind: number): number {
  return Math.min(MAX_OFFSET_HOURS, Math.max(MIN_OFFSET_HOURS, Math.round(-minutesBehind / 60)));
}
