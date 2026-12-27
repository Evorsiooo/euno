import { useEffect, useState } from "react";
import { withQuery, type Addressed } from "../../../shared/ui/address";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { LoadingRows } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { PageHead, PublicColumn } from "../../../shared/ui/public-page";
import { Artwork } from "../../../shared/ui/station-art";
import { cx } from "../../../shared/ui/cx";
import { timeRange } from "../../../shared/ui/time-range";
import { Timetable, type TimetableColumn } from "../../../shared/ui/timetable";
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

function ShowRow({ show, day, today, nowMs, timeZone }: { show: PublicShow; day: number; today: boolean; nowMs: number; timeZone: string }) {
  // A show past midnight is listed on two days; it is marked on the first only.
  const onNow = today && show.startUtcMs <= nowMs && nowMs < show.endUtcMs;
  return (
    <li className={cx("flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 border-b border-line py-4", onNow && "rounded-surface bg-accent-soft px-3")}>
      <span className="shrink-0 basis-full font-display text-title font-bold tabular-nums tablet:w-32 tablet:basis-auto">{timeText(show, timeZone, day)}</span>
      <span className="flex min-w-0 flex-1 basis-40 flex-col items-start gap-1">
        <span className="font-display text-title font-bold break-anywhere">{show.title}</span>
        {onNow ? <StatusBadge signal="synced" icon="on-air" className="whitespace-nowrap">On now</StatusBadge> : null}
        {show.hosts.length === 0 ? null : <span className="font-semibold break-anywhere text-fg-muted">With {show.hosts.join(", ")}</span>}
        {show.description === "" ? null : <span className="break-anywhere">{show.description}</span>}
      </span>
      <Artwork url={show.artworkUrl} seed={show.title} className="hidden w-24 shrink-0 rounded-control tablet:block" />
    </li>
  );
}

const dayId = (day: number) => `schedule-day-${day}`;

function DayShows({ day, today, nowMs, timeZone }: { day: Day; today: boolean; nowMs: number; timeZone: string }) {
  return (
    <section id={dayId(day.day)} tabIndex={-1} aria-label={label(day.day, "long")} className="flex min-w-0 flex-col">
      <h3 className="sticky top-under-onair z-1 min-w-0 border-b-2 border-fg bg-canvas py-2 font-display text-title font-bold break-anywhere">
        {today ? "Today · " : ""}
        {label(day.day, "long")}
      </h3>
      {day.shows.length === 0 ? (
        <p className="py-3 break-anywhere text-fg-muted">No shows.</p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-1">
          {day.shows.map((show) => (
            <ShowRow key={`${show.showId}-${show.startUtcMs}`} show={show} day={day.day} today={today} nowMs={nowMs} timeZone={timeZone} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** One press to a day further down. It moves the page and focus, not the address. */
function DayChips({ days }: { days: readonly Day[] }) {
  const go = (day: number) => {
    const section = document.getElementById(dayId(day));
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  };
  return (
    <nav aria-label="Days" className="flex min-w-0 flex-wrap gap-2">
      {days.map(({ day, shows }, index) => (
        <Button key={day} className={cx("!rounded-pill !px-3", shows.length === 0 && "!text-fg-muted")} onClick={() => go(day)}>
          {index === 0 ? "Today" : dayAndDate(day)}
        </Button>
      ))}
    </nav>
  );
}

const timeText = (show: PublicShow, timeZone: string, day?: number) => timeRange(show.startUtcMs, show.endUtcMs, timeZone, day);

/** The week side by side. A block has room for a name and a time; pressing it shows the rest. */
/** The show whose details are open, as the address names it. */
function useOpenShow(shows: readonly PublicShow[], { search, onNavigate }: Addressed): [PublicShow | null, (show: PublicShow | null) => void] {
  const asked = new URLSearchParams(search).get("show");
  const set = (show: PublicShow | null) => onNavigate(withQuery("/schedule", { view: "week", show: show === null ? null : keyOf(show) }), { keepScroll: true });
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

/** How many days show before the visitor asks for the week: the page goes on below. */
const FIRST_DAYS = 3;

/** The week as one list grouped by day. */
function Lineup({ days, nowMs, timeZone }: { days: readonly Day[]; nowMs: number; timeZone: string }) {
  const [all, setAll] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {all ? <DayChips days={days} /> : null}
      {(all ? days : days.slice(0, FIRST_DAYS)).map((day, index) => (
        <DayShows key={day.day} day={day} today={index === 0} nowMs={nowMs} timeZone={timeZone} />
      ))}
      {days.length <= FIRST_DAYS ? null : (
        <Button className="self-center" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer days" : "Show the whole week"}
        </Button>
      )}
    </div>
  );
}

/** From tablet width the week can also be seen side by side; a link to one show opens it there. */
function Views({ days, shows, nowMs, timeZone, search, onNavigate }: { days: readonly Day[]; shows: readonly PublicShow[]; nowMs: number; timeZone: string } & Addressed) {
  const asked = new URLSearchParams(search);
  const grid = asked.get("view") === "week" || asked.get("show") !== null;
  const show = (view: string | null) => onNavigate(withQuery("/schedule", { view }), { keepScroll: true });
  return (
    <>
      <div role="group" aria-label="View" className="hidden min-w-0 gap-2 self-center tablet:flex">
        <Button variant={grid ? "secondary" : "strong"} aria-pressed={!grid} onClick={() => show(null)}>
          Lineup
        </Button>
        <Button variant={grid ? "strong" : "secondary"} aria-pressed={grid} onClick={() => show("week")}>
          Week grid
        </Button>
      </div>
      <div className={grid ? "min-w-0 tablet:hidden" : "min-w-0"}>
        <Lineup days={days} nowMs={nowMs} timeZone={timeZone} />
      </div>
      {grid ? (
        <div className="hidden min-w-0 flex-col tablet:flex">
          <WideWeek days={days} shows={shows} nowMs={nowMs} timeZone={timeZone} search={search} onNavigate={onNavigate} />
        </div>
      ) : null}
    </>
  );
}

/** The "Schedule" part of the public page (ux-spec 3.3), in the visitor's own time zone. */
export function SchedulePage(address: Addressed) {
  const { state, reload } = usePublicSchedule();
  const nowMs = useNow(state.status === "ready" ? state.clockOffsetMs : 0);
  const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <PublicColumn className="!gap-6">
      <PageHead title="Schedule" note={<p>Times in your time zone: {timeZone}. Auto-DJ music plays between shows.</p>} />
      {state.status === "loading" ? (
        <LoadingRows label="Loading the schedule" />
      ) : state.status === "error" ? (
        <ErrorState title="Could not load the schedule" action={<Button onClick={reload}>Try again</Button>}>
          Try again.
        </ErrorState>
      ) : state.shows.length === 0 ? (
        <EmptyState title="No shows are scheduled." />
      ) : (
        <>
          {state.cut ? <p className="min-w-0 break-anywhere text-fg-muted">The list is long, so later shows are not listed.</p> : null}
          <Views days={weekFrom(state.shows, nowMs, timeZone, state.toUtcMs)} shows={state.shows} nowMs={nowMs} timeZone={timeZone} {...address} />
        </>
      )}
    </PublicColumn>
  );
}
