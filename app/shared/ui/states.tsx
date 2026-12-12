import type { ReactNode } from "react";
import { cx } from "./cx";

/**
 * Empty state: why it is empty, what the area is for, one next step (design guide section 3).
 * Pass a different message for "first time" and "no matches for this search".
 */
export function EmptyState({ title, children, action, className }: { title: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex min-w-0 flex-col items-start gap-3 rounded-surface bg-surface-muted p-6", className)}>
      <h3 className="min-w-0 font-display text-title font-medium break-words text-fg">{title}</h3>
      <div className="min-w-0 break-words text-fg-muted">{children}</div>
      {action}
    </div>
  );
}

/** Recoverable error: what the person was doing, one thing to do next (a retry button). Never raw codes or system detail. */
export function ErrorState({ title, children, action, className }: { title: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role="alert" className={cx("flex min-w-0 flex-col items-start gap-3 rounded-surface bg-error-soft p-6", className)}>
      <h3 className="min-w-0 font-display text-title font-medium break-words text-fg">{title}</h3>
      <div className="min-w-0 break-words text-fg">{children}</div>
      {action}
    </div>
  );
}
