/*
 * The listener's side of the site: one long page with big headings and no page bar. Studio and Admin keep their own blocks.
 */
import type { ReactNode } from "react";
import { cx } from "./cx";
import { IconButton, type ButtonProps } from "./button";

/** The name of a large part of the public page, centred. */
export function PageHead({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <header className="flex min-w-0 flex-col items-center gap-1 text-center">
      <h2 className="max-w-full min-w-0 font-display text-stage font-bold break-anywhere">{title}</h2>
      {note === undefined ? null : <div className="min-w-0 break-anywhere text-fg-muted">{note}</div>}
    </header>
  );
}

/** The column every public page sits in. */
export function PublicColumn({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("mx-auto flex w-full max-w-270 min-w-0 flex-col gap-10 px-4 py-6 tablet:px-8 tablet:py-10", className)}>{children}</div>;
}

/** A part of a public page: its name over a heavy rule. */
export function PublicSection({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cx("flex min-w-0 flex-col", className)}>
      <div className="flex min-w-0 flex-wrap items-end gap-2 border-b-2 border-fg pb-2">
        <h2 className="min-w-0 font-display text-title font-bold break-anywhere">{title}</h2>
        {action === undefined ? null : <span className="ml-auto flex min-w-0">{action}</span>}
      </div>
      {children}
    </section>
  );
}

/** The round Play / Pause button, the one thing a listener is here to press. */
export function RoundPlay({ pause, className, ...rest }: Omit<ButtonProps, "children" | "aria-label"> & { pause: boolean }) {
  return <IconButton label={pause ? "Pause" : "Play"} icon={pause ? "pause" : "play"} variant="primary" className={cx("round-play !size-play shrink-0 !rounded-pill", className)} {...rest} />;
}
