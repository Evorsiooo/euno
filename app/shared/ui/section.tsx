import type { ReactNode } from "react";
import { cx } from "./cx";
import { Heading } from "./heading";

/**
 * One block of a settings or status screen: a heading, a short line of help and the content, flat on the page and divided
 * from the next by one thin line. Never put one inside another.
 */
export function Section({ title, description, aside, children, className }: { title: string; description?: string; /** A state or one action, at the end of the title row. */ aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("section-block flex min-w-0 flex-col gap-3 border-b border-line py-5 first:pt-0 last:border-b-0", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <Heading level={2} size="title">
            {title}
          </Heading>
          {aside}
        </div>
        {description === undefined ? null : <p className="break-anywhere text-fg-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}
