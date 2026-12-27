import { Button } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { Icon } from "../../../shared/ui/icons";
import { Strip } from "../../../shared/ui/strip";
import { dayLabel, dayOf, nowAndNext, timeRange } from "../model/calendar";
import type { Show } from "../model/scheduleApi";

type NowStripProps = { shows: readonly Show[]; timeZone: string; nowMs: number; today: number; onOpenStudio: () => void };

/** One line under the page bar: what is on now, what comes next, and the way into the Studio for a show someone hosts. */
export function NowStrip({ shows, timeZone, nowMs, today, onOpenStudio }: NowStripProps) {
  const { current, next } = nowAndNext(shows, timeZone, nowMs);
  const startOf = (utcMs: number, end: number) => timeRange(utcMs, end, timeZone).slice(0, 5);
  const nextText = next === null ? "" : `${next.show.title}, ${dayOf(next.date) === today ? "today" : dayLabel(dayOf(next.date))} ${startOf(next.startUtcMs, next.endUtcMs)}`;
  return (
    <Strip className="text-caption">
      <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className={cx("size-2 shrink-0 rounded-pill", current === null ? "bg-line-strong" : "bg-synced")} />
        <p className="min-w-0 break-anywhere">
          {current === null ? (
            next === null ? <span className="text-fg-muted">{shows.length === 0 ? "No shows yet. Auto-DJ plays on its own until you add one." : "No shows in the next week."}</span> : <><span className="text-fg-muted">No show now. Next: </span><b>{nextText}</b></>
          ) : (
            <>
              <b>Now: {current.show.title}</b>
              <span className="text-fg-muted">{` until ${timeRange(current.startUtcMs, current.endUtcMs, timeZone).slice(-5)}${nextText === "" ? "" : ` · next: ${nextText}`}`}</span>
            </>
          )}
        </p>
      </div>
      <p className="min-w-0 break-anywhere text-fg-muted">Times in {timeZone}</p>
      {[current, next].some((airing) => airing !== null && airing.show.djs.length > 0) ? (
        <Button variant="strong" onClick={onOpenStudio}>
          <Icon name="mic" />
          Open Live
        </Button>
      ) : null}
    </Strip>
  );
}
