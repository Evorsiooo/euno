import type { ReactNode } from "react";
import { cx } from "./cx";

/* An overview is a centred column of named groups, each a short list in one box. No lines run across the page. */

export function Group({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cx("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 className="min-w-0 text-body font-semibold break-anywhere">{title}</h2>
        {action === undefined ? null : <span className="ml-auto flex min-w-0">{action}</span>}
      </div>
      {children}
    </section>
  );
}

export function Rows({ children }: { children: ReactNode }) {
  return <ul className="flex min-w-0 flex-col overflow-hidden rounded-surface border border-line bg-surface">{children}</ul>;
}

/** One row: a picture, a title with a line under it, a short word at the far end and a button after it. */
export function Row({ lead, title, detail, end, action }: { lead?: ReactNode; title: ReactNode; detail?: string; end?: string; action?: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-3 border-b border-line px-3.5 py-2.5 last:border-b-0">
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="line-clamp-2 min-w-0 font-semibold break-anywhere">{title}</span>
        {detail === undefined || detail === "" ? null : <span className="line-clamp-1 min-w-0 text-caption break-anywhere text-fg-muted">{detail}</span>}
      </span>
      {end === undefined ? null : <span className="shrink-0 text-caption text-fg-muted tabular-nums">{end}</span>}
      {action}
    </li>
  );
}
