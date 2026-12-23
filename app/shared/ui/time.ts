/** Time display: one way of writing a length or a clock on every screen. */

function written(total: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor(total / 60) % 60;
  return hours === 0 ? `${minutes}:${two(total % 60)}` : `${hours}:${two(minutes)}:${two(total % 60)}`;
}

const seconds = (ms: number, round: (value: number) => number): number => (Number.isFinite(ms) && ms > 0 ? round(ms / 1_000) : 0);

/** A clock that runs: 0:25, 12:04, 1:02:03. Counts whole seconds that have passed. */
export const clockText = (ms: number): string => written(seconds(ms, Math.floor));

/** How long something is, to the nearest second. */
export const lengthText = (ms: number): string => written(seconds(ms, Math.round));

/* Dates and times of day, written one way everywhere: "23 Dec 2026", "09:42", "23 Dec 2026, 09:42", in the viewer's time zone. */

const DATE: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
const TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

export const dateText = (ms: number): string => new Intl.DateTimeFormat("en-GB", DATE).format(ms);

export const dateTimeText = (ms: number): string => new Intl.DateTimeFormat("en-GB", { ...DATE, ...TIME }).format(ms);

/** A time of day, with the short weekday in front when it is not today. */
export const timeOfDayText = (ms: number): string =>
  new Intl.DateTimeFormat("en-GB", { ...TIME, ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { weekday: "short" }) }).format(ms);

/** Only the time of day, for a list where the day is already clear. */
export const timeText = (ms: number): string => new Intl.DateTimeFormat("en-GB", TIME).format(ms);
