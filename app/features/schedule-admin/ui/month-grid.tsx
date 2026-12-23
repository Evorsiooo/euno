import { cx } from "../../../shared/ui/cx";
import { Icon } from "../../../shared/ui/icons";
import { dayLabel, timeRange, type CalendarDay } from "../model/calendar";
import { describeAiring, toneOf, type CalendarProps } from "./airing";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function DayCell({ cell, ...props }: { cell: CalendarDay } & CalendarProps) {
  const { day, airings } = cell;
  return (
    <div role="group" aria-label={dayLabel(day)} className={cx("flex min-w-0 flex-col gap-1 border-b border-l border-line p-1", day === props.today && "bg-surface-muted")}>
      <span aria-hidden="true" className={cx("self-start rounded-pill px-2 text-caption", day === props.today ? "bg-accent font-semibold text-accent-fg" : "text-fg-muted")}>
        {new Date(day * 86_400_000).getUTCDate()}
      </span>
      {airings.map((airing) => {
        const { short, range, name, onNow } = describeAiring(airing, props);
        const onDay = timeRange(airing.startUtcMs, airing.endUtcMs, props.timeZone, day);
        return (
          <button
            key={`${airing.show.id}-${airing.startUtcMs}`}
            type="button"
            aria-label={name}
            title={`${airing.show.title}, ${range}`}
            onClick={() => props.onOpen(airing)}
            className={cx("flex min-h-touch-min min-w-0 items-center gap-1 rounded-control border px-1 text-left text-caption text-fg", toneOf(airing), onNow && "ring-2 ring-synced")}
          >
            {short ? <Icon name="warn" className="size-3 shrink-0 text-warn" /> : null}
            <span className="truncate">{`${onNow ? "On now · " : ""}${onDay === range ? range.slice(0, 5) : onDay} ${airing.show.title}`}</span>
          </button>
        );
      })}
      {/* The rest of the cell starts a show that day; "New show" is the keyboard way. */}
      <button type="button" tabIndex={-1} aria-label={`New show on ${dayLabel(day)}`} onClick={() => props.onNew(day)} className="min-h-touch-min flex-1 rounded-control hover:bg-control-hover" />
    </div>
  );
}

/** A month as a grid of days (Monday first), filling the page. */
export function MonthGrid(props: CalendarProps) {
  const lead = ((((props.days[0]?.day ?? 0) + 3) % 7) + 7) % 7;
  return (
    <div role="group" aria-label="Month" className="flex min-w-0 flex-1 flex-col">
      <div aria-hidden="true" className="grid grid-cols-7 border-b border-line bg-surface">
        {WEEKDAYS.map((name) => (
          <span key={name} className="border-l border-line py-2 text-center text-caption text-fg-muted">
            {name}
          </span>
        ))}
      </div>
      <div className="grid flex-1 auto-rows-fr grid-cols-7">
        {Array.from({ length: lead }, (_, i) => (
          <div key={`lead-${i}`} aria-hidden="true" className="border-b border-l border-line" />
        ))}
        {props.days.map((cell) => (
          <DayCell key={cell.day} cell={cell} {...props} />
        ))}
      </div>
    </div>
  );
}
