import type { ReactNode } from "react";
import { cx } from "./cx";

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
