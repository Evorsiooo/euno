import { useEffect, useState } from "react";
import { dateOfDayNumber, dayNumberAt } from "../../../../core";
import { Button, IconButton } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { ErrorState } from "../../../shared/ui/states";
import { Tabs } from "../../../shared/ui/tabs";
import { TopBar } from "../../../shared/ui/top-bar";
import { calendar, daysOf, rangeLabel, step, type View } from "../model/calendar";
import { useSchedule, type ScheduleState } from "../model/useSchedule";
import { CalendarView } from "./calendar-view";
import { NowStrip } from "./now-strip";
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

type Ready = Extract<ScheduleState, { status: "ready" }>;

function Calendar({ state, onOpen }: { state: Ready; onOpen: (target: Target) => void }) {
  const now = useNow();
  const today = dayNumberAt(now, state.timeZone);
  const [view, setView] = useState<View>("week");
  const [picked, setPicked] = useState<number | null>(null);
  const day = picked ?? today;
  const days = calendar(state.shows, state.timeZone, daysOf(view, day));
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line bg-canvas px-4 py-2">
        <IconButton label="Previous" icon="previous" onClick={() => setPicked(step(view, day, -1))} />
        <p role="status" className="min-w-0 text-center font-semibold break-anywhere">
          {rangeLabel(view, daysOf(view, day))}
        </p>
        <IconButton label="Next" icon="next" onClick={() => setPicked(step(view, day, 1))} />
        <Button onClick={() => setPicked(null)}>Today</Button>
        <Tabs label="Calendar view" variant="segmented" items={VIEWS} value={view} onValueChange={(id) => setView(id as View)} />
        <p className="ml-auto min-w-0 text-caption break-anywhere text-fg-muted">Times in {state.timeZone}</p>
      </div>
      <NowStrip shows={state.shows} timeZone={state.timeZone} nowMs={now} today={today} />
      {state.shows.length === 0 ? <p className="border-b border-line px-4 py-2 break-anywhere">No shows yet. Auto-DJ plays on its own until you add one.</p> : null}
      <CalendarView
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
      {/* Kept mounted (only hidden) while the editor is open. */}
      <div className={target === null ? "flex min-w-0 flex-1 flex-col" : "hidden"}>
        <TopBar
          title="Schedule"
          end={
            <Button variant="primary" disabled={state.status !== "ready"} focusableWhenDisabled onClick={() => state.status === "ready" && open({ show: null, date: dateOfDayNumber(dayNumberAt(Date.now(), state.timeZone)) })}>
              New show
            </Button>
          }
        />
        {message === null ? null : <Notice tone="synced" className="rounded-none">{message}</Notice>}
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
        ) : (
          <Calendar state={state} onOpen={open} />
        )}
      </div>
    </>
  );
}
