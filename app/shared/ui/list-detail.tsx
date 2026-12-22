import type { ReactNode } from "react";
import { cx } from "./cx";

/*
 * One thing picked from many: the list on the left, the thing picked beside it, each scrolling on its own. Below desktop
 * width only one of the two shows: beside the side menu a tablet is too narrow for both. The screen around it is one window high from desktop width.
 */
export function ListDetail({ label, list, detailOpen, children }: { label: string; list: ReactNode; detailOpen: boolean; children: ReactNode }) {
  return (
    <div data-workspace className="flex min-w-0 flex-col desktop:min-h-0 desktop:flex-1 desktop:flex-row">
      <section aria-label={label} className={cx("min-w-0 flex-col bg-surface desktop:flex desktop:w-pane desktop:shrink-0 desktop:overflow-y-auto desktop:border-r desktop:border-line", detailOpen ? "hidden" : "flex")}>
        {list}
      </section>
      <div className={cx("min-w-0 flex-col desktop:flex desktop:flex-1 desktop:overflow-y-auto", detailOpen ? "flex" : "hidden")}>{children}</div>
    </div>
  );
}

const ITEM = "relative flex w-full min-w-0 items-center gap-3 border-b border-line px-4 py-2 text-left hover:bg-control-hover";

export function ListItem({ lead, title, meta, selected = false, onClick }: { lead: ReactNode; title: string; meta?: string; selected?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-current={selected ? "true" : undefined} className={cx(ITEM, selected && "bg-accent-soft")} onClick={onClick}>
      {selected ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.75 bg-accent" /> : null}
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-control bg-surface-muted text-fg-muted">
        {lead}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="min-w-0 truncate font-semibold">{title}</span>
        {meta === undefined ? null : <span className="min-w-0 truncate text-caption text-fg-muted">{meta}</span>}
      </span>
    </button>
  );
}

/** The top of the picked thing: what it is and what can be done with it. It stays while the rest scrolls. */
export function PaneHead({ children }: { children: ReactNode }) {
  return <div className="z-1 flex min-h-bar min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-canvas px-3 py-1 sticky top-under-onair tablet:top-below-bar tablet:px-5 desktop:top-0">{children}</div>;
}
