import { Button } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { Heading } from "../../../shared/ui/heading";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Icon } from "../../../shared/ui/icons";
import { notFilled, type Choice } from "../model/scheduleApi";
import { dayLabel, shortDayLabel, timeRange, type Airing, type CalendarDay, type View } from "../model/calendar";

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

const GRID: Record<View, string> = {
  day: "grid-cols-1",
  week: "grid-cols-1 desktop:grid-cols-7",
  month: "grid-cols-1 desktop:grid-cols-7",
};

export function AiringCard({ airing, nowMs, timeZone, playlists, onOpen }: { airing: Airing } & Pick<CalendarProps, "nowMs" | "timeZone" | "playlists" | "onOpen">) {
  const short = notFilled(airing.show.playlistId, airing.show.durationMinutes, playlists) !== null;
  const onNow = airing.startUtcMs <= nowMs && nowMs < airing.endUtcMs;
  const range = timeRange(airing.startUtcMs, airing.endUtcMs, timeZone);
  return (
    <li className="min-w-0">
      {/* The whole card opens the show, so its words get the full width of a narrow column. */}
      <button
        type="button"
        aria-label={`Edit ${airing.show.title}, ${dayLabel(dayOf(airing))}, ${range}${onNow ? ", on now" : ""}${short ? ", not filled with music" : ""}`}
        onClick={() => onOpen(airing)}
        className={cx("flex min-h-touch w-full min-w-0 flex-col items-start gap-1 rounded-control border bg-surface p-2 text-left hover:bg-control-hover", onNow ? "border-synced" : "border-line")}
      >
        {onNow ? <StatusBadge signal="synced">On now</StatusBadge> : null}
        <span className="text-caption break-anywhere text-fg-muted">{range}</span>
        <span className="min-w-0 font-semibold break-anywhere">{airing.show.title}</span>
        {airing.show.djs.length === 0 ? null : <span className="text-caption break-anywhere text-fg-muted">{airing.show.djs.map((dj) => dj.username).join(", ")}</span>}
        {short ? (
          <span className="flex min-w-0 items-start gap-1 text-caption break-anywhere text-fg-muted">
            <Icon name="warn" className="size-4 shrink-0 text-warn" />
            Not filled
          </span>
        ) : null}
      </button>
    </li>
  );
}

const dayOf = (airing: Airing): number => Date.parse(`${airing.date}T00:00:00Z`) / 86_400_000;

/** The days of the view. A narrow screen lists them; a wide one puts a week or a month in seven columns. */
export function CalendarView({ view, days, today, nowMs, timeZone, playlists, onOpen, onNew }: CalendarProps) {
  // A month starts in the column of its weekday (Monday first).
  const lead = view === "month" ? (((days[0]?.day ?? 0) + 3) % 7) : 0;
  return (
    <div className={cx("grid min-w-0 gap-2", GRID[view])}>
      {Array.from({ length: lead }, (_, i) => (
        <div key={`lead-${i}`} aria-hidden="true" className="hidden desktop:block" />
      ))}
      {days.map(({ day, airings }) => (
        <section
          key={day}
          aria-label={dayLabel(day)}
          // In a month on a narrow screen, days with nothing on them are left out (today stays).
          className={cx("flex min-w-0 flex-col gap-2 rounded-surface bg-surface-muted p-2", view === "month" && airings.length === 0 && day !== today && "hidden desktop:flex")}
        >
          <Heading level={2} size="title" className="text-body">
            {day === today ? `Today, ${shortDayLabel(day)}` : shortDayLabel(day)}
          </Heading>
          {airings.length === 0 ? null : (
            <ul className="flex min-w-0 flex-col gap-2">
              {airings.map((airing) => (
                <AiringCard key={`${airing.show.id}-${airing.startUtcMs}`} airing={airing} nowMs={nowMs} timeZone={timeZone} playlists={playlists} onOpen={onOpen} />
              ))}
            </ul>
          )}
          <Button variant="quiet" aria-label={`New show on ${dayLabel(day)}`} onClick={() => onNew(day)} className="self-start">
            Add show
          </Button>
        </section>
      ))}
    </div>
  );
}
