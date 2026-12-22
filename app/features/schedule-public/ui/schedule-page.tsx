import { useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Heading } from "../../../shared/ui/heading";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Strip } from "../../../shared/ui/strip";
import { Timetable, type TimetableColumn } from "../../../shared/ui/timetable";
import { TopBar } from "../../../shared/ui/top-bar";
import { blocksOn, minuteOfDay, usePublicSchedule, weekFrom, type Day, type PublicShow } from "../model/publicSchedule";

/** How often the "On now" mark is checked against the clock. */
const CLOCK_TICK_MS = 30_000;

function useNow(offsetMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now + offsetMs;
}

const label = (day: number, weekday: "long" | "short") => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday, day: "numeric", month: weekday === "long" ? "long" : "short" }).format(day * 86_400_000);

const part = (day: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(day * 86_400_000);
const dayAndDate = (day: number) => `${part(day, { weekday: "short" })} ${part(day, { day: "numeric" })}`;
const month = (day: number) => part(day, { month: "short" });

function ShowRow({ show, nowMs, timeZone }: { show: PublicShow; nowMs: number; timeZone: string }) {
  const onNow = show.startUtcMs <= nowMs && nowMs < show.endUtcMs;
  return (
    <li className="flex min-w-0 gap-3 border-b border-line bg-surface px-3 py-2">
      <span className="w-24 shrink-0 text-caption font-semibold tabular-nums">{timeText(show, timeZone)}</span>
      <span className="flex min-w-0 flex-1 flex-col items-start">
        <span className="font-semibold break-anywhere">{show.title}</span>
        {onNow ? <StatusBadge signal="synced">On now</StatusBadge> : null}
        {show.hosts.length === 0 ? null : <span className="text-caption break-anywhere text-fg-muted">With {show.hosts.join(", ")}</span>}
        {show.description === "" ? null : <span className="text-caption break-anywhere">{show.description}</span>}
      </span>
      {show.artworkUrl === null ? null : <img src={show.artworkUrl} alt="" loading="lazy" className="size-12 shrink-0 rounded-control object-cover" />}
    </li>
  );
}

function DayShows({ day, nowMs, timeZone }: { day: Day; nowMs: number; timeZone: string }) {
  if (day.shows.length === 0) return <p className="border-b border-line bg-surface px-3 py-3 text-caption break-anywhere text-fg-muted">No shows. Auto-DJ music plays.</p>;
  return (
    <ul className="flex min-w-0 flex-col">
      {day.shows.map((show) => (
        <ShowRow key={`${show.showId}-${show.startUtcMs}`} show={show} nowMs={nowMs} timeZone={timeZone} />
      ))}
    </ul>
  );
}

const timeText = (show: PublicShow, timeZone: string) => {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  return `${time.format(show.startUtcMs)} to ${time.format(show.endUtcMs)}`;
};

/** The week side by side. A block has room for a name and a time; pressing it shows the rest. */
function WideWeek({ days, shows, nowMs, timeZone }: { days: readonly Day[]; shows: readonly PublicShow[]; nowMs: number; timeZone: string }) {
  const [open, setOpen] = useState<PublicShow | null>(null);
  const today = days[0]?.day ?? 0;
  const columns: TimetableColumn[] = days.map(({ day }) => ({
    key: String(day),
    heading: dayAndDate(day),
    headingMore: month(day),
    label: label(day, "long"),
    today: day === today,
    blocks: blocksOn(shows, day, timeZone).map(({ show, startMin, endMin }) => {
      const current = show.startUtcMs <= nowMs && nowMs < show.endUtcMs;
      return {
        key: `${show.showId}-${show.startUtcMs}`,
        startMin,
        endMin,
        lengthMin: (show.endUtcMs - show.startUtcMs) / 60_000,
        title: show.title,
        detail: timeText(show, timeZone),
        name: `${show.title}, ${label(day, "long")}, ${timeText(show, timeZone)}${current ? ", on now" : ""}`,
        tone: "accent",
        current,
        past: show.endUtcMs <= nowMs,
        warn: false,
        onOpen: () => setOpen(show),
      };
    }),
  }));
  return (
    <>
      <Timetable label="Week by hour" columns={columns} nowMin={minuteOfDay(nowMs, today, timeZone)} />
      <Dialog open={open !== null} onOpenChange={(next) => (next ? undefined : setOpen(null))} title={open?.title ?? ""} {...(open === null ? {} : { description: timeText(open, timeZone) })} closeLabel="Close">
        {open === null || open.artworkUrl === null ? null : <img src={open.artworkUrl} alt="" className="max-w-full self-start rounded-control" />}
        {open === null || open.hosts.length === 0 ? null : <p className="break-anywhere">With {open.hosts.join(", ")}</p>}
        {open === null || open.description === "" ? null : <p className="break-anywhere">{open.description}</p>}
      </Dialog>
    </>
  );
}

/** Narrow screens: one day at a time, picked from the week. */
function NarrowWeek({ days, nowMs, timeZone }: { days: readonly Day[]; nowMs: number; timeZone: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const shown = days.find((d) => d.day === picked) ?? days[0];
  return (
    <div className="flex min-w-0 flex-col tablet:hidden">
      <Strip role="group" aria-label="Day">
        {days.map((d) => (
          <Button key={d.day} aria-pressed={d === shown} variant={d === shown ? "strong" : "secondary"} onClick={() => setPicked(d.day)}>
            {label(d.day, "short")}
          </Button>
        ))}
      </Strip>
      {shown === undefined ? null : (
        <section aria-label={label(shown.day, "long")} className="flex min-w-0 flex-col">
          <Heading level={2} size="title" className="border-b border-line bg-surface-muted px-3 py-2 text-caption">
            {label(shown.day, "long")}
          </Heading>
          <DayShows day={shown} nowMs={nowMs} timeZone={timeZone} />
        </section>
      )}
    </div>
  );
}

/** The public "Schedule" page (ux-spec 3.3), in the visitor's own time zone. */
export function SchedulePage() {
  const { state, reload } = usePublicSchedule();
  const nowMs = useNow(state.status === "ready" ? state.clockOffsetMs : 0);
  const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <>
      <TopBar title="Schedule" />
      {state.status === "loading" ? (
        <div role="status" aria-label="Loading the schedule" className="flex flex-col gap-2 p-4 tablet:p-6">
          <Skeleton className="h-touch" />
          <Skeleton className="h-touch" />
          <Skeleton className="h-touch" />
        </div>
      ) : state.status === "error" ? (
        <ErrorState title="Could not load the schedule" action={<Button onClick={reload}>Try again</Button>} className="m-4 tablet:m-6">
          Try again.
        </ErrorState>
      ) : state.shows.length === 0 ? (
        <EmptyState title="No shows are scheduled." className="m-4 tablet:m-6">
          Auto-DJ music plays between shows.
        </EmptyState>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col">
          <Strip className="text-caption">
            <p className="min-w-0 break-anywhere text-fg-muted">Times in your time zone: {timeZone}</p>
          </Strip>
          <NarrowWeek days={weekFrom(state.shows, nowMs, timeZone, state.toUtcMs)} nowMs={nowMs} timeZone={timeZone} />
          <div className="hidden min-w-0 flex-1 flex-col tablet:flex">
            <WideWeek days={weekFrom(state.shows, nowMs, timeZone, state.toUtcMs)} shows={state.shows} nowMs={nowMs} timeZone={timeZone} />
          </div>
        </div>
      )}
    </>
  );
}
