import { cx } from "./cx";

/* A load under a second shows nothing (ux-spec, section 1): both blocks below appear only after that. */

/** Block placeholder with the real size of what is loading, so the layout does not jump. Use for loads of 1 to 10 seconds. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cx("show-late", className)}>
      <div className="size-full rounded-control bg-line motion-pulse" />
    </div>
  );
}

/** The placeholder for a list or a form that is loading: rows of the size of a control, announced with the label. */
export function LoadingRows({ label, rows = 3, className }: { label: string; rows?: number; className?: string }) {
  return (
    <div role="status" aria-label={label} className={cx("flex min-w-0 flex-col gap-2", className)}>
      {Array.from({ length: rows }, (_, row) => (
        <Skeleton key={row} className="h-touch" />
      ))}
    </div>
  );
}

/** Spinner for a single block that waits 2 to 10 seconds. Announced with the label you pass (for example "Loading tracks"). Stops under reduced motion. */
export function Spinner({ label }: { label: string }) {
  return (
    <span className="show-late">
      <span role="status" className="inline-flex items-center gap-2 text-fg-muted">
        <span aria-hidden="true" className="size-5 rounded-pill border-2 border-line-strong border-t-accent motion-spin" />
        <span>{label}</span>
      </span>
    </span>
  );
}
