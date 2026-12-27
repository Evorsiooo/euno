import type { ReactNode } from "react";
import { cx } from "./cx";

/*
 * The layout of a live or editing screen: columns under the page bar, each with its own head and its own scroll. The
 * screen around it is one window high from tablet width; on a phone the columns stack and the page scrolls.
 */
export function Workspace({ children, desk = false }: { children: ReactNode; desk?: boolean }) {
  return (
    <div data-workspace {...(desk ? { "data-desk": true } : {})} className={desk ? "relative flex min-w-0 flex-col tablet:min-h-0 tablet:flex-1 tablet:content-start tablet:overflow-y-auto" : "flex min-w-0 flex-col tablet:min-h-0 tablet:flex-1 tablet:flex-row"}>
      {children}
    </div>
  );
}

/** Columns that share one scrolling column between tablet and desktop width, one above the other, and stand side by side from desktop. */
export function ColumnGroup({ children, desk = false }: { children: ReactNode; desk?: boolean }) {
  // On the desk the two are placed by the desk's own grid (the decks across the top), and the desk scrolls as a whole.
  return <div className={desk ? "contents" : "flex min-w-0 flex-col tablet:flex-1 tablet:basis-0 tablet:overflow-y-auto desktop:contents"}>{children}</div>;
}

export function Column({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("flex min-w-0 flex-col border-b border-line desktop:overflow-y-auto desktop:border-r desktop:border-b-0 desktop:last:border-r-0", className)}>{children}</div>;
}

/** A named part of a column. Its head stays in place while the column scrolls. */
export function Panel({ title, count, actions, className, children }: { title: string; count?: string; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col border-t border-line first:border-t-0">
      <div className="z-1 flex min-h-bar min-w-0 flex-wrap items-center gap-2 border-b border-line bg-canvas px-3 tablet:sticky tablet:top-0 desktop:px-4">
        <h2 className="min-w-0 text-body font-semibold break-anywhere">{title}</h2>
        {count === undefined ? null : <span className="text-caption text-fg-muted tabular-nums">{count}</span>}
        {actions === undefined ? null : <div className="ml-auto flex min-w-0 items-center gap-2 py-1">{actions}</div>}
      </div>
      <div className={cx("flex min-w-0 flex-col gap-3 p-3 desktop:px-4", className)}>{children}</div>
    </section>
  );
}
