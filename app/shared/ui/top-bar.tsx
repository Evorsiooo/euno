import type { ReactNode } from "react";
import { cx } from "./cx";
import { Heading } from "./heading";

/**
 * The bar at the top of a screen: the title, then tabs, search and filters, and on the far end the one
 * main action. On a phone the title and the main action share the first line and the tools wrap onto the second; from tablet width everything sits on one line and ends in one thin line. From tablet width the bar is at least as tall as the side menu's station name row (4.25rem), so the two lines meet and the texts share one centre.
 */
export function TopBar({ title, level = 1, tools, end, className }: { title: string; level?: 1 | 2; tools?: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <header className={cx("flex min-w-0 flex-wrap items-center gap-3 border-b border-line bg-canvas px-4 py-3 tablet:min-h-[4.25rem] tablet:py-0", className)}>
      <Heading level={level} size="title" className="max-w-full">
        {title}
      </Heading>
      {tools === undefined ? null : (
        <div className="order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 tablet:order-2 tablet:flex-1 tablet:basis-0 tablet:flex-nowrap">{tools}</div>
      )}
      {end === undefined ? null : <div className="order-2 ml-auto flex max-w-full min-w-0 items-center gap-2 tablet:order-3">{end}</div>}
    </header>
  );
}
