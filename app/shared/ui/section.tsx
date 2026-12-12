import type { ReactNode } from "react";
import { cx } from "./cx";
import { Heading } from "./heading";

/**
 * A flat block of a settings or status screen: a heading, a short line of help and the content, divided
 * from the next block by one thin line. Not a card: do not draw a frame around it.
 */
export function Section({ title, description, children, className }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cx("flex min-w-0 flex-col gap-3 border-b border-line py-5 last:border-b-0", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <Heading level={2} size="title">
          {title}
        </Heading>
        {description === undefined ? null : <p className="break-anywhere text-fg-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}
