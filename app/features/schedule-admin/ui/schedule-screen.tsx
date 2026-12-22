import { useEffect, useState } from "react";
import { dateOfDayNumber, dayNumberAt } from "../../../../core";
import { Button, IconButton } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { ErrorState } from "../../../shared/ui/states";
import { Strip } from "../../../shared/ui/strip";
import { Tabs } from "../../../shared/ui/tabs";
import { TopBar } from "../../../shared/ui/top-bar";
import { calendar, daysOf, rangeLabel, step, type View } from "../model/calendar";
import { useRoomyBar } from "../model/useRoomyBar";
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

type Week = { readonly view: View; readonly picked: number | null };

/** The tools above the calendar: move through time and choose day, week or month. */
function Tools({ week, today, onChange }: { week: Week; today: number; onChange: (next: Week) => void }) {
  const { view, picked } = week;
  const day = picked ?? today;
  return (
    <>
      <IconButton label="Previous" icon="previous" variant="secondary" onClick={() => onChange({ view, picked: step(view, day, -1) })} />
      <IconButton label="Next" icon="next" variant="secondary" onClick={() => onChange({ view, picked: step(view, day, 1) })} />
      <Button onClick={() => onChange({ view, picked: null })}>Today</Button>
      <p role="status" className="min-w-0 font-semibold whitespace-nowrap">
        {rangeLabel(view, daysOf(view, day))}
      </p>
      <div className="ml-auto">
        <Tabs label="Calendar view" variant="segmented" items={VIEWS} value={view} onValueChange={(id) => onChange({ view: id as View, picked })} />
      </div>
    </>
  );
}

type CalendarBodyProps = { readonly state: Ready; readonly week: Week; readonly now: number; readonly onOpen: (target: Target) => void; readonly onOpenStudio: () => void };

function Calendar({ state, week, now, onOpen, onOpenStudio }: CalendarBodyProps) {
  const today = dayNumberAt(now, state.timeZone);
  const days = calendar(state.shows, state.timeZone, daysOf(week.view, week.picked ?? today));
  return (
    <>
      <NowStrip shows={state.shows} timeZone={state.timeZone} nowMs={now} today={today} onOpenStudio={onOpenStudio} />
      {state.shows.length === 0 ? <p className="border-b border-line px-3 py-2 break-anywhere tablet:px-5">No shows yet. Auto-DJ plays on its own until you add one.</p> : null}
      <CalendarView
        view={week.view}
        days={days}
        today={today}
        nowMs={now}
        timeZone={state.timeZone}
        playlists={state.playlists}
        onOpen={(airing) => onOpen({ show: airing.show, date: airing.date })}
        onNew={(d, time) => onOpen({ show: null, date: dateOfDayNumber(d), ...(time === undefined ? {} : { time }) })}
      />
    </>
  );
}

/** What the last change did, and whether the calendar below is out of date. */
function Said({ message, stale, onRetry }: { message: string | null; stale: boolean; onRetry: () => void }) {
  return (
    <>
      {message === null ? null : <Notice tone="synced" className="rounded-none">{message}</Notice>}
      {stale ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Notice tone="error" className="min-w-0 flex-1 rounded-none">
            The calendar below could not be updated.
          </Notice>
          <Button onClick={onRetry} className="mx-3">
            Try again
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** The Admin "Schedule" screen (ux-spec 5.4): place shows in time. */
export function ScheduleScreen({ onOpenStudio }: { onOpenStudio: () => void }) {
  const { state, reload } = useSchedule();
  const [target, setTarget] = useState<Target | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [week, setWeek] = useState<Week>({ view: "week", picked: null });
  const now = useNow();
  const roomy = useRoomyBar();
  const ready = state.status === "ready" ? state : null;
  const done = (text: string | null) => {
    setTarget(null);
    setMessage(text);
    if (text !== null) reload();
  };
  const open = (next: Target) => {
    setMessage(null);
    setTarget(next);
  };
  const tools = ready === null ? null : <Tools week={week} today={dayNumberAt(now, ready.timeZone)} onChange={setWeek} />;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <TopBar
        title="Schedule"
        {...(tools !== null && roomy ? { tools } : {})}
        end={
          <Button variant="primary" disabled={ready === null} focusableWhenDisabled onClick={() => ready !== null && open({ show: null, date: dateOfDayNumber(dayNumberAt(Date.now(), ready.timeZone)) })}>
            New show
          </Button>
        }
      />
      {tools === null || roomy ? null : <Strip>{tools}</Strip>}
      <Said message={message} stale={ready?.stale === true} onRetry={reload} />
      {state.status === "loading" ? (
        <div role="status" aria-label="Loading the schedule" className="flex flex-col gap-2 p-3 tablet:p-5">
          <Skeleton className="h-touch" />
          <Skeleton className="h-touch" />
          <Skeleton className="h-touch" />
        </div>
      ) : state.status === "error" ? (
        <ErrorState title="Could not load the schedule" action={<Button onClick={reload}>Try again</Button>} className="m-3 tablet:m-5">
          Try again.
        </ErrorState>
      ) : (
        <Calendar state={state} week={week} now={now} onOpen={open} onOpenStudio={onOpenStudio} />
      )}
      {target !== null && ready !== null ? <ShowEditor target={target} timeZone={ready.timeZone} people={ready.people} playlists={ready.playlists} onDone={done} /> : null}
    </div>
  );
}
