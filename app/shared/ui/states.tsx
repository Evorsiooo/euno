import type { ReactNode } from "react";
import { cx } from "./cx";

const BOX = "flex min-w-0 flex-col items-start rounded-surface";

type Props = { title: string; children?: ReactNode; action?: ReactNode; className?: string; /** Inside a section, pane or dialog rather than a whole page: smaller, and no heading. */ compact?: boolean };

function Words({ title, children, compact, tone }: Pick<Props, "title" | "children" | "compact"> & { tone: string }) {
  return (
    <>
      {compact === true ? <p className="min-w-0 font-semibold break-anywhere text-fg">{title}</p> : <h2 className="min-w-0 text-title font-semibold break-anywhere text-fg">{title}</h2>}
      {children === undefined ? null : <div className={cx("min-w-0 break-anywhere", tone)}>{children}</div>}
    </>
  );
}

/**
 * Empty state: why it is empty, what the area is for, one next step (design guide section 3).
 * Pass a different message for "first time" and "no matches for this search". Every empty list uses it.
 */
export function EmptyState({ action, className, compact, ...words }: Props) {
  return (
    <div className={cx(BOX, "bg-surface-muted", compact === true ? "gap-2 p-4" : "gap-3 p-6", className)}>
      <Words {...words} compact={compact} tone="text-fg-muted" />
      {action}
    </div>
  );
}

/** Recoverable error: what the person was doing, one thing to do next (a retry button). Never raw codes or system detail. */
export function ErrorState({ action, className, compact, ...words }: Props) {
  return (
    <div role="alert" className={cx(BOX, "bg-error-soft", compact === true ? "gap-2 p-4" : "gap-3 p-6", className)}>
      <Words {...words} compact={compact} tone="text-fg" />
      {action}
    </div>
  );
}
