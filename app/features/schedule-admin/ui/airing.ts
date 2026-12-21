import { dayLabel, dayOf, timeRange, type Airing, type CalendarDay, type View } from "../model/calendar";
import { notFilled, type Choice } from "../model/scheduleApi";

export type CalendarProps = {
  readonly view: View;
  readonly days: readonly CalendarDay[];
  readonly today: number;
  readonly nowMs: number;
  readonly timeZone: string;
  readonly playlists: readonly Choice[];
  readonly onOpen: (airing: Airing) => void;
  readonly onNew: (day: number, time?: string) => void;
};

/** What every drawing of an airing needs: its times, its state and the name a screen reader hears. */
export function describeAiring(airing: Airing, { nowMs, timeZone, playlists }: Pick<CalendarProps, "nowMs" | "timeZone" | "playlists">) {
  const onNow = airing.startUtcMs <= nowMs && nowMs < airing.endUtcMs;
  const short = notFilled(airing.show.playlistId, airing.show.durationMinutes, playlists) !== null;
  const range = timeRange(airing.startUtcMs, airing.endUtcMs, timeZone);
  const hosts = airing.show.djs.map((dj) => dj.username).join(", ");
  const name = `Edit ${airing.show.title}, ${dayLabel(dayOf(airing.date))}, ${range}${onNow ? ", on now" : ""}${short ? ", not filled with music" : ""}`;
  return { onNow, past: airing.endUtcMs <= nowMs, short, range, hosts, name };
}

/** A hosted show takes the station's accent; one that plays by itself stays quiet. */
export const toneOf = (airing: Airing): string => (airing.show.djs.length > 0 ? "border-accent bg-accent-soft" : "border-line-strong bg-surface-muted");
