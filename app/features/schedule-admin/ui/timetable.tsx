import { cx } from "../../../shared/ui/cx";
import { Icon } from "../../../shared/ui/icons";
import { blocksOf, dayLabel, hourLabel, hourRange, shortDayLabel, type Block } from "../model/calendar";
import { describeAiring, toneOf, type CalendarProps } from "./airing";

type Hours = { readonly first: number; readonly last: number };

/** Where a moment of the day sits in the column, as a share of its height. */
const share = (minutes: number, { first, last }: Hours) => ((minutes - first * 60) / ((last - first) * 60)) * 100;

function EventBlock({ block, hours, ...props }: { block: Block; hours: Hours } & CalendarProps) {
  const { airing, startMin, endMin } = block;
  const { onNow, past, short, range, hosts, name } = describeAiring(airing, props);
  // A block of about an hour has room for one line only.
  const oneLine = endMin - startMin < 90;
  return (
    <button
      type="button"
      aria-label={name}
      title={`${airing.show.title}, ${range}`}
      onClick={() => props.onOpen(airing)}
      // Position and height come from the show's own times.
      style={{ top: `${share(startMin, hours)}%`, height: `max(1.5rem, calc(${share(endMin, hours) - share(startMin, hours)}% - 2px))` }}
      className={cx("absolute inset-x-1 flex min-w-0 flex-col overflow-hidden rounded-control border px-1.5 py-0.5 text-left text-caption text-fg", toneOf(airing), onNow && "ring-2 ring-synced", past && "opacity-60")}
    >
      <span className="flex min-w-0 shrink-0 items-center gap-1 font-semibold">
        {short ? <Icon name="warn" className="size-3 shrink-0 text-warn" /> : null}
        <span className="truncate">{oneLine ? `${onNow ? "On now · " : ""}${airing.show.title}` : airing.show.title}</span>
      </span>
      {oneLine ? null : <span className="truncate">{onNow ? `On now · ${hosts}` : `${range}${hosts === "" ? "" : ` · ${hosts}`}`}</span>}
    </button>
  );
}

function DayColumn({ blocks, day, hours, ...props }: { blocks: readonly Block[]; day: number; hours: Hours } & CalendarProps) {
  const nowMin = blocksOf({ day, airings: [{ startUtcMs: props.nowMs, endUtcMs: props.nowMs } as Block["airing"]] }, props.timeZone)[0]?.startMin ?? 0;
  const showNow = day === props.today && nowMin >= hours.first * 60 && nowMin < hours.last * 60;
  return (
    <div role="group" aria-label={dayLabel(day)} className={cx("relative grid min-w-0 border-l border-line", day === props.today && "bg-surface-muted")} style={{ gridTemplateRows: `repeat(${hours.last - hours.first}, minmax(0, 1fr))` }}>
      {/* A click on an empty hour starts a show then. The keyboard has "New show", so these are not tab stops. */}
      {Array.from({ length: hours.last - hours.first }, (_, i) => (
        <button key={i} type="button" tabIndex={-1} aria-label={`New show on ${dayLabel(day)} at ${hourLabel(hours.first + i)}`} onClick={() => props.onNew(day, hourLabel(hours.first + i))} className="min-w-0 border-b border-line hover:bg-control-hover" />
      ))}
      {showNow ? <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-0.5 bg-accent" style={{ top: `${share(nowMin, hours)}%` }} /> : null}
      {blocks.map((block) => (
        <EventBlock key={`${block.airing.show.id}-${block.airing.startUtcMs}`} block={block} hours={hours} {...props} />
      ))}
    </div>
  );
}

/** The timetable (ux-spec 5.4): the days side by side, hour by hour, filling the page. */
export function Timetable(props: CalendarProps) {
  const columns = props.days.map((day) => ({ day: day.day, blocks: blocksOf(day, props.timeZone) }));
  const hours = hourRange(columns.flatMap((c) => c.blocks));
  const rows = hours.last - hours.first;
  const template = `3.5rem repeat(${columns.length}, minmax(0, 1fr))`;
  return (
    <div role="group" aria-label={props.view === "day" ? "Day by hour" : "Week by hour"} className="flex min-w-0 flex-1 flex-col">
      <div className="grid min-w-0 border-b border-line bg-surface" style={{ gridTemplateColumns: template }}>
        <div />
        {columns.map(({ day }) => (
          <button key={day} type="button" aria-label={`New show on ${dayLabel(day)}`} onClick={() => props.onNew(day)} className="flex min-h-touch min-w-0 items-center justify-center border-l border-line px-1 text-caption text-fg-muted hover:bg-control-hover">
            <span className={cx("truncate rounded-pill px-2", day === props.today && "bg-accent font-semibold text-accent-fg")}>{shortDayLabel(day)}</span>
            {day === props.today ? <span className="sr-only">Today</span> : null}
          </button>
        ))}
      </div>
      {/* Every hour keeps a readable height; taller screens stretch them to fill the page. */}
      <div className="grid min-w-0 flex-1" style={{ gridTemplateColumns: template, minHeight: `${rows * 2.25}rem` }}>
        <div aria-hidden="true" className="grid text-right text-caption text-fg-muted" style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {Array.from({ length: rows }, (_, i) => (
            <span key={i} className="pr-2">
              {hourLabel(hours.first + i)}
            </span>
          ))}
        </div>
        {columns.map(({ day, blocks }) => (
          <DayColumn key={day} day={day} blocks={blocks} hours={hours} {...props} />
        ))}
      </div>
    </div>
  );
}
