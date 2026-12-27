import type { MouseEvent, ReactNode } from "react";
import { cx } from "./cx";

/* An overview is a centred column of named groups, each a short list in one box. No lines run across the page. */

export function Group({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cx("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex min-h-touch min-w-0 flex-wrap items-center gap-2">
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

const ROW = "flex min-w-0 items-center gap-3 px-3.5 py-2.5";

/** Where a row leads. A plain click stays in the app; a modified one (new tab) is left to the browser. */
export type RowLink = { readonly href: string; readonly onOpen: () => void };

function open(event: MouseEvent, onOpen: () => void): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onOpen();
}

/**
 * One row: a picture, a title with a line under it, a short word at the far end and a button after it. With `link`,
 * the whole row (all but the button) is one link.
 */
export function Row({ lead, title, detail, end, action, link }: { lead?: ReactNode; title: ReactNode; detail?: string; end?: string; action?: ReactNode; link?: RowLink }) {
  const words = (
    <>
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="line-clamp-2 min-w-0 font-semibold break-anywhere">{title}</span>
        {detail === undefined || detail === "" ? null : <span className="line-clamp-1 min-w-0 text-caption break-anywhere text-fg-muted">{detail}</span>}
      </span>
      {end === undefined ? null : <span className="shrink-0 text-caption text-fg-muted tabular-nums">{end}</span>}
    </>
  );
  return (
    <li className={cx("border-b border-line last:border-b-0", link === undefined ? ROW : "flex min-w-0 items-center")}>
      {link === undefined ? (
        words
      ) : (
        <a href={link.href} onClick={(event) => open(event, link.onOpen)} className={cx(ROW, "min-h-touch-small flex-1 hover:bg-control-hover focus-visible:-outline-offset-2")}>
          {words}
        </a>
      )}
      {action}
    </li>
  );
}
