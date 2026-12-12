import type { ReactNode } from "react";
import { cx } from "./cx";
import { Heading } from "./heading";

/**
 * The bar at the top of a screen: the title, then tabs, search and filters, and on the far end the one
 * main action. It wraps on narrow screens (the end slot drops to its own line) and ends in one thin line.
 */
export function TopBar({ title, tools, end, className }: { title: string; tools?: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <header className={cx("flex min-w-0 flex-wrap items-center gap-3 border-b border-line bg-canvas px-4 py-3", className)}>
      <Heading level={1} size="title" className="shrink-0">
        {title}
      </Heading>
      {tools === undefined ? null : <div className="flex min-w-0 flex-wrap items-center gap-2">{tools}</div>}
      {end === undefined ? null : <div className="ml-auto flex shrink-0 items-center gap-2">{end}</div>}
    </header>
  );
}
