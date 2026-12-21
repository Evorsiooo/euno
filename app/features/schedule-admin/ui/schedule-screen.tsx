import { useEffect, useState } from "react";
import { dateOfDayNumber, dayNumberAt } from "../../../../core";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { Tabs } from "../../../shared/ui/tabs";
import { TopBar } from "../../../shared/ui/top-bar";
import { calendar, dayLabel, daysOf, monthLabel, step, type View } from "../model/calendar";
import { useSchedule, type ScheduleState } from "../model/useSchedule";
import { CalendarView, type CalendarProps } from "./calendar-view";
import { HourGrid } from "./hour-grid";
import { ShowEditor, type Target } from "./show-editor";

const VIEWS = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
] as const;

/** How often the "On now" mark is checked against the clock. */
const CLOCK_TICK_MS = 30_000;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function title(view: View, day: number): string {
  if (view === "month") return monthLabel(day);
  const first = daysOf(view, day)[0] ?? day;
  return view === "day" ? dayLabel(day) : `Week of ${dayLabel(first)}`;
}

/**
 * A day is always an hour-by-hour grid. A week is one on a wide screen and a list of days on a narrow one, where seven
 * columns do not fit. A month is a grid of days.
 */
function Days(props: CalendarProps) {
  if (props.view === "month") return <CalendarView {...props} />;
  if (props.view === "day") return <HourGrid {...props} />;
  return (
    <>
      <div className="hidden min-w-0 desktop:block">
        <HourGrid {...props} />
      </div>
      <div className="min-w-0 desktop:hidden">
        <CalendarView {...props} />
      </div>
    </>
  );
}

type Ready = Extract<ScheduleState, { status: "ready" }>;

function Calendar({ state, onOpen }: { state: Ready; onOpen: (target: Target) => void }) {
  const now = useNow();
  const today = dayNumberAt(now, state.timeZone);
  const [view, setView] = useState<View>("week");
  const [picked, setPicked] = useState<number | null>(null);
  const day = picked ?? today;
  const days = calendar(state.shows, state.timeZone, daysOf(view, day));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Tabs label="Calendar view" variant="segmented" items={VIEWS} value={view} onValueChange={(id) => setView(id as View)} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button onClick={() => setPicked(step(view, day, -1))}>Previous</Button>
        <Button onClick={() => setPicked(null)}>Today</Button>
        <Button onClick={() => setPicked(step(view, day, 1))}>Next</Button>
        <p role="status" className="min-w-0 font-semibold break-anywhere">
          {title(view, day)}
        </p>
      </div>
      <p className="text-caption break-anywhere text-fg-muted">Times are in the station's time zone: {state.timeZone}</p>
      {state.shows.length === 0 ? <EmptyState title="No shows yet">Auto-DJ plays on its own until you add one.</EmptyState> : null}
      <Days
        view={view}
        days={days}
        today={today}
        nowMs={now}
        timeZone={state.timeZone}
        playlists={state.playlists}
        onOpen={(airing) => onOpen({ show: airing.show, date: airing.date })}
        onNew={(d, time) => onOpen({ show: null, date: dateOfDayNumber(d), ...(time === undefined ? {} : { time }) })}
      />
    </div>
  );
}

/** The Admin "Schedule" screen (ux-spec 5.4): place shows in time. */
export function ScheduleScreen() {
  const { state, reload } = useSchedule();
  const [target, setTarget] = useState<Target | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // The calendar stays mounted while the editor is open, so it comes back on the same view and week.
  const done = (text: string | null) => {
    setTarget(null);
    setMessage(text);
    if (text !== null) reload();
  };
  const open = (next: Target) => {
    setMessage(null);
    setTarget(next);
  };

  return (
    <>
      {target !== null && state.status === "ready" ? <ShowEditor target={target} timeZone={state.timeZone} people={state.people} playlists={state.playlists} onDone={done} /> : null}
      <div hidden={target !== null}>
        <TopBar
          title="Schedule"
          end={
            <Button variant="primary" disabled={state.status !== "ready"} focusableWhenDisabled onClick={() => state.status === "ready" && open({ show: null, date: dateOfDayNumber(dayNumberAt(Date.now(), state.timeZone)) })}>
              New show
            </Button>
          }
        />
        <div className="flex min-w-0 flex-col gap-4 p-4 tablet:p-6">
          {message === null ? null : <Notice tone="synced">{message}</Notice>}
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
          ) : (
            <Calendar state={state} onOpen={open} />
          )}
        </div>
      </div>
    </>
  );
}
