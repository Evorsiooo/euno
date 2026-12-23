import { useEffect, useState } from "react";
import { withQuery, type Addressed } from "../../../shared/ui/address";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Strip } from "../../../shared/ui/strip";
import { timeRange } from "../../../shared/ui/time-range";
import { Timetable, type TimetableColumn } from "../../../shared/ui/timetable";
import { TopBar } from "../../../shared/ui/top-bar";
import { blocksOn, minuteOfDay, usePublicSchedule, weekFrom, type Day, type PublicShow } from "../model/publicSchedule";
import { screenTimings } from "../../../entities/station/timings";

function useNow(offsetMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), screenTimings().onNowTickMs);
    return () => window.clearInterval(timer);
  }, []);
  return now + offsetMs;
}

const label = (day: number, weekday: "long" | "short") => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday, day: "numeric", month: weekday === "long" ? "long" : "short" }).format(day * 86_400_000);

const part = (day: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(day * 86_400_000);
const dayAndDate = (day: number) => `${part(day, { weekday: "short" })} ${part(day, { day: "numeric" })}`;
const month = (day: number) => part(day, { month: "short" });

/** One airing of a show, as the address names it. */
const keyOf = (show: PublicShow): string => `${show.showId}-${show.startUtcMs}`;

function ShowRow({ show, day, nowMs, timeZone }: { show: PublicShow; day: number; nowMs: number; timeZone: string }) {
  const onNow = show.startUtcMs <= nowMs && nowMs < show.endUtcMs;
  return (
    <li className="flex min-w-0 items-center gap-3 border-b border-line bg-surface px-3 py-2.5">
      <span className="w-14 shrink-0 text-caption font-semibold tabular-nums">{timeText(show, timeZone, day)}</span>
      <span aria-hidden="true" className="w-0.75 shrink-0 self-stretch rounded-pill bg-accent" />
      <span className="flex min-w-0 flex-1 flex-col items-start">
        <span className="font-semibold break-anywhere">{show.title}</span>
        {onNow ? <StatusBadge signal="synced" icon="on-air" className="whitespace-nowrap">On now</StatusBadge> : null}
        {show.hosts.length === 0 ? null : <span className="text-caption break-anywhere text-fg-muted">With {show.hosts.join(", ")}</span>}
        {show.description === "" ? null : <span className="text-caption break-anywhere">{show.description}</span>}
      </span>
      {show.artworkUrl === null ? null : <img src={show.artworkUrl} alt="" loading="lazy" className="size-10 shrink-0 rounded-control object-cover" />}
    </li>
  );
}

function DayShows({ day, today, nowMs, timeZone }: { day: Day; today: boolean; nowMs: number; timeZone: string }) {
  return (
    <section aria-label={label(day.day, "long")} className="flex min-w-0 flex-col">
      <h2 className="sticky top-under-onair z-1 min-w-0 border-b border-line bg-surface-muted px-3 py-1.5 text-caption font-semibold break-anywhere text-fg-muted">
        {today ? "Today · " : ""}
        {label(day.day, "long")}
      </h2>
      {day.shows.length === 0 ? (
        <p className="border-b border-line bg-surface px-3 py-2.5 text-caption break-anywhere text-fg-muted">No shows. Auto-DJ music plays.</p>
      ) : (
        <ul className="flex min-w-0 flex-col">
          {day.shows.map((show) => (
            <ShowRow key={`${show.showId}-${show.startUtcMs}`} show={show} day={day.day} nowMs={nowMs} timeZone={timeZone} />
          ))}
        </ul>
      )}
    </section>
  );
}

const timeText = (show: PublicShow, timeZone: string, day?: number) => timeRange(show.startUtcMs, show.endUtcMs, timeZone, day);

/** The week side by side. A block has room for a name and a time; pressing it shows the rest. */
/** The show whose details are open, as the address names it. */
function useOpenShow(shows: readonly PublicShow[], { search, onNavigate }: Addressed): [PublicShow | null, (show: PublicShow | null) => void] {
  const asked = new URLSearchParams(search).get("show");
  const set = (show: PublicShow | null) => onNavigate(withQuery("/schedule", { show: show === null ? null : keyOf(show) }), { keepScroll: true });
  return [shows.find((show) => keyOf(show) === asked) ?? null, set];
}

function WideWeek({ days, shows, nowMs, timeZone, search, onNavigate }: { days: readonly Day[]; shows: readonly PublicShow[]; nowMs: number; timeZone: string } & Addressed) {
  const [open, setOpen] = useOpenShow(shows, { search, onNavigate });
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
        key: keyOf(show),
        startMin,
        endMin,
        lengthMin: (show.endUtcMs - show.startUtcMs) / 60_000,
        title: show.title,
        detail: timeText(show, timeZone, day),
        detailNow: "",
        name: `${show.title}, ${label(day, "long")}, ${timeText(show, timeZone, day)}${current ? ", on now" : ""}`,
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

/** Narrow screens: the whole week as one list grouped by day. */
function Agenda({ days, nowMs, timeZone }: { days: readonly Day[]; nowMs: number; timeZone: string }) {
  return (
    <div className="flex min-w-0 flex-col tablet:hidden">
      {days.map((day, index) => (
        <DayShows key={day.day} day={day} today={index === 0} nowMs={nowMs} timeZone={timeZone} />
      ))}
    </div>
  );
}

/** The public "Schedule" page (ux-spec 3.3), in the visitor's own time zone. */
export function SchedulePage(address: Addressed) {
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
            {state.cut ? <p className="min-w-0 break-anywhere text-fg-muted">The list is long, so later shows are not listed.</p> : null}
          </Strip>
          <Agenda days={weekFrom(state.shows, nowMs, timeZone, state.toUtcMs)} nowMs={nowMs} timeZone={timeZone} />
          <div className="hidden min-w-0 flex-1 flex-col tablet:flex">
            <WideWeek days={weekFrom(state.shows, nowMs, timeZone, state.toUtcMs)} shows={state.shows} nowMs={nowMs} timeZone={timeZone} {...address} />
          </div>
        </div>
      )}
    </>
  );
}
