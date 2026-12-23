import { cx } from "./cx";
import { Icon } from "./icons";

/** One thing on the timetable, in minutes after midnight of its column's day. */
export type TimetableBlock = {
  readonly key: string;
  readonly startMin: number;
  readonly endMin: number;
  /** The whole length in minutes, also when only a part of it falls on this day. */
  readonly lengthMin: number;
  readonly title: string;
  readonly detail: string;
  /** What follows "On now" while it is on, in place of `detail`: the grid already shows the time. */
  readonly detailNow?: string;
  /** Said by a screen reader in place of the visible words. */
  readonly name: string;
  readonly tone: "accent" | "quiet";
  readonly current: boolean;
  readonly past: boolean;
  readonly warn: boolean;
  readonly onOpen: () => void;
};

export type TimetableColumn = {
  readonly key: string;
  readonly heading: string;
  /** Added to the heading only where the screen is wide enough for it, for example the month. */
  readonly headingMore?: string;
  /** The full day, as a screen reader says it. */
  readonly label: string;
  readonly today: boolean;
  readonly blocks: readonly TimetableBlock[];
  /** Set where an empty hour (or the day's heading) starts something new. */
  readonly onNew?: (hour?: number) => void;
};

type Hours = { readonly first: number; readonly last: number };

export const hourText = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;

/** 07:00 to 23:00, wider when something is earlier or later, so a usual week needs no scrolling. */
function hourRange(blocks: readonly TimetableBlock[]): Hours {
  return { first: Math.min(7, ...blocks.map((b) => Math.floor(b.startMin / 60))), last: Math.max(23, ...blocks.map((b) => Math.ceil(b.endMin / 60))) };
}

const share = (minutes: number, { first, last }: Hours) => ((minutes - first * 60) / ((last - first) * 60)) * 100;

/**
 * The least height of an hour, in rem. A long day gets tighter hours so it still fits one screen, and short blocks make
 * them taller, so every block keeps a line of text without covering the next one. Under a finger a block of half an hour
 * or more is also a full touch target (44 px, and the 2 px gap under it): the day then scrolls. Exported for tests.
 */
export function hourHeight(blocks: readonly Pick<TimetableBlock, "lengthMin">[], rows: number, touch: boolean): number {
  const shortest = Math.max(1, Math.min(60, ...blocks.map((b) => b.lengthMin)));
  const fitted = Math.min(5, Math.max(rows > 17 ? 1.5 : 2.25, 66 / shortest));
  return touch ? Math.max(fitted, Math.min(5.75, (2.875 * 60) / shortest)) : fitted;
}

const TONE = { accent: "border-accent bg-accent-soft", quiet: "border-line-strong bg-surface-muted" };

function Block({ block, hours }: { block: TimetableBlock; hours: Hours }) {
  // A block of about an hour has room for one line only.
  const oneLine = block.endMin - block.startMin < 90;
  const state = block.current ? "On now" : "";
  return (
    <button
      type="button"
      aria-label={block.name}
      title={`${block.title}, ${block.detail}`}
      onClick={block.onOpen}
      // Position and height come from the block's own times.
      style={{ top: `${share(block.startMin, hours)}%`, height: `calc(${share(block.endMin, hours) - share(block.startMin, hours)}% - var(--spacing) / 2)` }}
      className={cx("absolute inset-x-1 flex min-w-0 flex-col overflow-hidden rounded-control border px-1.5 text-left text-caption text-fg", TONE[block.tone], block.current && "ring-2 ring-synced", block.past && "opacity-60")}
    >
      <span className="flex min-w-0 shrink-0 items-center gap-1 font-semibold">
        {block.warn ? <Icon name="warn" className="size-3 shrink-0 text-warn" /> : null}
        <span className="truncate">{oneLine && state !== "" ? `${state} · ${block.title}` : block.title}</span>
      </span>
      {oneLine ? null : <span className="truncate">{state === "" ? block.detail : [state, block.detailNow ?? block.detail].filter(Boolean).join(" · ")}</span>}
    </button>
  );
}

function Column({ column, hours, nowMin }: { column: TimetableColumn; hours: Hours; nowMin: number }) {
  const rows = hours.last - hours.first;
  const showNow = column.today && nowMin >= hours.first * 60 && nowMin < hours.last * 60;
  const onNew = column.onNew;
  return (
    <div role="group" aria-label={column.label} className={cx("relative grid min-w-0 border-l border-line", column.today && "bg-surface-muted")} style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
      {Array.from({ length: rows }, (_, i) =>
        onNew === undefined ? (
          <div key={i} className="border-b border-line" />
        ) : (
          // A click on an empty hour is a shortcut; the keyboard has the screen's own "new" button, so these are not tab stops.
          <button key={i} type="button" tabIndex={-1} aria-label={`New show on ${column.label} at ${hourText(hours.first + i)}`} onClick={() => onNew(hours.first + i)} className="min-w-0 border-b border-line hover:bg-control-hover" />
        ),
      )}
      {showNow ? <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-0.5 bg-accent" style={{ top: `${share(nowMin, hours)}%` }} /> : null}
      {column.blocks.map((block) => (
        <Block key={block.key} block={block} hours={hours} />
      ))}
    </div>
  );
}

function Heading({ column }: { column: TimetableColumn }) {
  const inner = (
    <>
      <span className={cx("truncate rounded-pill px-1 desktop:px-2", column.today && "bg-accent font-semibold text-accent-fg")}>
        {column.heading}
        {column.headingMore === undefined ? null : <span className="hidden desktop:inline"> {column.headingMore}</span>}
      </span>
      {column.today ? <span className="sr-only">Today</span> : null}
    </>
  );
  const box = "flex min-h-touch min-w-0 items-center justify-center border-l border-line px-1 text-caption text-fg-muted";
  const onNew = column.onNew;
  return onNew === undefined ? (
    <div className={box}>{inner}</div>
  ) : (
    <button type="button" aria-label={`${[column.heading, column.headingMore].filter(Boolean).join(" ")}: New show on ${column.label}`} onClick={() => onNew()} className={cx(box, "hover:bg-control-hover")}>
      {inner}
    </button>
  );
}

/** Days side by side, hour by hour, filling the space it is given. */
export function Timetable({ label, columns, nowMin }: { label: string; columns: readonly TimetableColumn[]; nowMin: number }) {
  const blocks = columns.flatMap((c) => c.blocks);
  const hours = hourRange(blocks);
  const rows = hours.last - hours.first;
  const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const template = `calc(var(--spacing) * 14) repeat(${columns.length}, minmax(0, 1fr))`;
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-1 flex-col">
      <div className="grid min-w-0 border-b border-line bg-surface" style={{ gridTemplateColumns: template }}>
        <div />
        {columns.map((column) => (
          <Heading key={column.key} column={column} />
        ))}
      </div>
      {/* Every hour keeps a readable height; taller screens stretch them to fill the page. */}
      <div className="grid min-w-0 flex-1" style={{ gridTemplateColumns: template, minHeight: `${rows * hourHeight(blocks, rows, touch)}rem` }}>
        <div aria-hidden="true" className="grid text-right text-caption text-fg-muted" style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {Array.from({ length: rows }, (_, i) => (
            <span key={i} className="pr-2">
              {hourText(hours.first + i)}
            </span>
          ))}
        </div>
        {columns.map((column) => (
          <Column key={column.key} column={column} hours={hours} nowMin={nowMin} />
        ))}
      </div>
    </div>
  );
}
