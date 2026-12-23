import { Button } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { Heading } from "../../../shared/ui/heading";
import { dayLabel, timeRange } from "../model/calendar";
import { describeAiring, toneOf, type CalendarProps } from "./airing";

/** Narrow screens: the same days as a list, one heading per day, because seven columns do not fit. */
export function Agenda(props: CalendarProps) {
  // A month lists every day, so a show can be added on an empty one; empty days take one line there.
  const month = props.view === "month";
  return (
    <div className="flex min-w-0 flex-col">
      {props.days.map(({ day, airings }) => (
        <section key={day} aria-label={dayLabel(day)} className="flex min-w-0 flex-col">
          <div className="sticky top-0 z-1 flex min-w-0 items-center justify-between gap-2 border-b border-line bg-surface-muted px-4">
            <Heading level={2} size="title" className="text-caption">
              {day === props.today ? `Today, ${dayLabel(day)}` : dayLabel(day)}
            </Heading>
            <Button variant="quiet" aria-label={`Add show on ${dayLabel(day)}`} onClick={() => props.onNew(day)}>
              Add show
            </Button>
          </div>
          {airings.length === 0 && !month ? <p className="border-b border-line bg-surface px-4 py-3 text-caption text-fg-muted">Nothing scheduled</p> : null}
          {airings.map((airing) => {
            const { onNow, short, hosts } = describeAiring(airing, props);
            const note = [onNow ? "On now" : "", hosts, short ? "Not filled" : ""].filter((part) => part !== "").join(" · ");
            const time = timeRange(airing.startUtcMs, airing.endUtcMs, props.timeZone, day);
            // Named by what it shows, so it can be asked for by those words, then the day.
            const name = `Edit ${[airing.show.title, note, time].filter((part) => part !== "").join(" ")}, ${dayLabel(day)}${onNow ? ", on now" : ""}${short ? ", not filled with music" : ""}`;
            return (
              <button key={`${airing.show.id}-${airing.startUtcMs}`} type="button" aria-label={name} onClick={() => props.onOpen(airing)} className="flex min-h-touch w-full min-w-0 items-center gap-3 border-b border-line bg-surface px-4 py-2 text-left hover:bg-control-hover">
                <span aria-hidden="true" className={cx("w-1 self-stretch rounded-pill border", toneOf(airing))} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold break-anywhere">{airing.show.title}</span>{" "}
                  {note === "" ? null : <span className="text-caption break-anywhere text-fg-muted">{note}</span>}
                </span>{" "}
                {/* Drawn first, read after the show's name. */}
                <span className="order-first w-24 shrink-0 text-caption font-semibold tabular-nums">{time}</span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}
