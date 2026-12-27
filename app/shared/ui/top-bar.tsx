import type { ReactNode } from "react";
import { cx } from "./cx";
import { Heading } from "./heading";

/**
 * The 56 px bar on top of every screen: the title, then filters and search, then the actions, all from the left, so nothing sits alone at the far end of a wide screen.
 * Below desktop width the title and the actions share the first row and the tools take their own row under it.
 * From tablet width it stays at the top while the page scrolls.
 */
export function TopBar({ title, level = 1, beside, tools, end, apart = false, pinned = false, loose = false, className }: { title: string; level?: 1 | 2; /** One control right after the title, kept well away from what is at the end. */ beside?: ReactNode; tools?: ReactNode; end?: ReactNode; /** Keeps the actions at the far end: one that must never be pressed by mistake for its neighbour (ending a broadcast). */ apart?: boolean; pinned?: boolean; /** Tall tools (filters) scroll away below desktop width instead of covering the page. */ loose?: boolean; className?: string }) {
  return (
    <header
      className={cx(
        "z-2 flex min-w-0 flex-wrap items-center gap-x-3 border-b border-line bg-canvas tablet:top-under-onair",
        loose ? "desktop:sticky" : "tablet:sticky",
        // On a phone too, where the bar says something that must not scroll away (on air).
        pinned && "sticky top-under-onair",
        // With tools the bar may grow, for a message under a filter.
        tools === undefined ? "tablet:h-bar tablet:flex-nowrap" : "desktop:min-h-bar desktop:flex-nowrap",
        className,
      )}
    >
      <div className="flex min-h-bar-row min-w-0 items-center gap-2 pl-3 tablet:pl-5">
        <Heading level={level} size="heading" className="max-w-full">
          {title}
        </Heading>
        {beside}
      </div>
      {tools === undefined ? null : (
        <div className="order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 border-t border-line px-3 py-2 tablet:px-5 desktop:order-2 desktop:flex-initial desktop:basis-auto desktop:flex-nowrap desktop:border-t-0 desktop:px-0 desktop:py-1">
          {tools}
        </div>
      )}
      {end === undefined ? null : <div className={cx("order-2 ml-auto flex max-w-full min-w-0 items-center gap-2 pr-3 tablet:pr-5 desktop:order-3", !apart && "tablet:ml-0")}>{end}</div>}
    </header>
  );
}
