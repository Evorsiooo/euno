import { useEffect, useState } from "react";
import { withQuery, type Addressed } from "../../../shared/ui/address";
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
import { screenTimings } from "../../../entities/station/timings";

const VIEWS = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
] as const;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), screenTimings().onNowTickMs);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

type Ready = Extract<ScheduleState, { status: "ready" }>;

type Week = { readonly view: View; readonly picked: number | null };

/** The last day number the calendar is asked for (early 2243). */
const LAST_DAY = 100_000;

/** What the address asks for: the view, the day looked at, and the open show. */
function readAddress(search: string): { readonly week: Week; readonly show: string | null; readonly date: string | null } {
  const query = new URLSearchParams(search);
  const view = VIEWS.find((item) => item.id === query.get("view"))?.id;
  const day = Number(query.get("day") ?? Number.NaN);
  // A day typed by hand that no calendar holds is ignored.
  return { week: { view: view ?? "week", picked: Number.isInteger(day) && day >= 0 && day <= LAST_DAY ? day : null }, show: query.get("show"), date: query.get("date") };
}

const addressOf = ({ view, picked }: Week, open: { show: string; date: string } | null): string =>
  withQuery("/admin/schedule", { view: view === "week" ? null : view, day: picked === null ? null : String(picked), ...open });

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
/** The show open in the editor: the one the address names, or a new one being written. */
function useTarget(week: Week, show: string | null, date: string | null, ready: Ready | null, onNavigate: Addressed["onNavigate"]) {
  // A new show is not a record yet, so only an existing one is in the address.
  const [creating, setCreating] = useState<Target | null>(null);
  const existing = ready?.shows.find((item) => item.id === show);
  const go = (next: Week, open: { show: string; date: string } | null, force = false) => onNavigate(addressOf(next, open), { keepScroll: true, force });
  return {
    target: existing !== undefined && date !== null ? { show: existing, date } : creating,
    go,
    close() {
      setCreating(null);
      if (show !== null) go(week, null, true);
    },
    open(next: Target) {
      if (next.show === null) setCreating(next);
      else go(week, { show: next.show.id, date: next.date });
    },
  };
}

export function ScheduleScreen({ onOpenStudio, search, onNavigate }: { onOpenStudio: () => void } & Addressed) {
  const { state, reload } = useSchedule();
  const [message, setMessage] = useState<string | null>(null);
  const { week, show, date } = readAddress(search);
  const now = useNow();
  const roomy = useRoomyBar();
  const ready = state.status === "ready" ? state : null;
  const editor = useTarget(week, show, date, ready, onNavigate);
  const { target } = editor;
  const done = (text: string | null) => {
    editor.close();
    setMessage(text);
    if (text !== null) reload();
  };
  const open = (next: Target) => {
    setMessage(null);
    editor.open(next);
  };
  const tools = ready === null ? null : <Tools week={week} today={dayNumberAt(now, ready.timeZone)} onChange={(next) => editor.go(next, null)} />;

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
