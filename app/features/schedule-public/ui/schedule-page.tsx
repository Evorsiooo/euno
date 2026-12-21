import { useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { Heading } from "../../../shared/ui/heading";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { TopBar } from "../../../shared/ui/top-bar";
import { usePublicSchedule, weekFrom, type Day, type PublicShow } from "../model/publicSchedule";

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

function ShowCard({ show, nowMs, timeZone }: { show: PublicShow; nowMs: number; timeZone: string }) {
  const onNow = show.startUtcMs <= nowMs && nowMs < show.endUtcMs;
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  return (
    <li className={cx("flex min-w-0 flex-col items-start gap-1 rounded-control border bg-surface p-3", onNow ? "border-synced" : "border-line")}>
      {onNow ? <StatusBadge signal="synced">On now</StatusBadge> : null}
      <span className="text-caption break-anywhere text-fg-muted">{`${time.format(show.startUtcMs)} to ${time.format(show.endUtcMs)}`}</span>
      <span className="min-w-0 font-semibold break-anywhere">{show.title}</span>
      {show.hosts.length === 0 ? null : <span className="text-caption break-anywhere text-fg-muted">With {show.hosts.join(", ")}</span>}
      {show.description === "" ? null : <span className="text-caption break-anywhere">{show.description}</span>}
    </li>
  );
}

function DayShows({ day, nowMs, timeZone }: { day: Day; nowMs: number; timeZone: string }) {
  if (day.shows.length === 0) return <p className="text-caption break-anywhere text-fg-muted">No shows. Auto-DJ music plays.</p>;
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {day.shows.map((show) => (
        <ShowCard key={`${show.showId}-${show.startUtcMs}`} show={show} nowMs={nowMs} timeZone={timeZone} />
      ))}
    </ul>
  );
}

/** Narrow screens: one day at a time, picked from the week. Wide screens: the whole week side by side. */
function Week({ days, nowMs, timeZone }: { days: readonly Day[]; nowMs: number; timeZone: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const shown = days.find((d) => d.day === picked) ?? days[0];
  return (
    <>
      <div className="flex min-w-0 flex-col gap-3 desktop:hidden">
        <div role="group" aria-label="Day" className="flex min-w-0 flex-wrap gap-2">
          {days.map((d) => (
            <Button key={d.day} aria-pressed={d === shown} variant={d === shown ? "strong" : "secondary"} onClick={() => setPicked(d.day)}>
              {label(d.day, "short")}
            </Button>
          ))}
        </div>
        {shown === undefined ? null : (
          <section aria-label={label(shown.day, "long")} className="flex min-w-0 flex-col gap-2">
            <Heading level={2} size="title">
              {label(shown.day, "long")}
            </Heading>
            <DayShows day={shown} nowMs={nowMs} timeZone={timeZone} />
          </section>
        )}
      </div>
      <div className="hidden min-w-0 grid-cols-7 gap-2 desktop:grid">
        {days.map((d) => (
          <section key={d.day} aria-label={label(d.day, "long")} className="flex min-w-0 flex-col gap-2 rounded-surface bg-surface-muted p-2">
            <Heading level={2} size="title" className="text-body">
              {label(d.day, "short")}
            </Heading>
            <DayShows day={d} nowMs={nowMs} timeZone={timeZone} />
          </section>
        ))}
      </div>
    </>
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
      <div className="flex min-w-0 flex-col gap-4 p-4 tablet:p-6">
        {state.status === "loading" ? (
          <div role="status" aria-label="Loading the schedule" className="flex flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : state.status === "error" ? (
          <ErrorState title="Could not load the schedule" action={<Button onClick={reload}>Try again</Button>}>
            Try again.
          </ErrorState>
        ) : state.shows.length === 0 ? (
          <EmptyState title="No shows are scheduled.">Auto-DJ music plays between shows.</EmptyState>
        ) : (
          <>
            <p className="text-caption break-anywhere text-fg-muted">Times in your time zone: {timeZone}</p>
            <Week days={weekFrom(state.shows, nowMs, timeZone, state.toUtcMs)} nowMs={nowMs} timeZone={timeZone} />
          </>
        )}
      </div>
    </>
  );
}
