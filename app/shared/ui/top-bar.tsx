import type { ReactNode } from "react";
import { cx } from "./cx";
import { Heading } from "./heading";

/**
 * The 56 px bar on top of every screen: the title, then filters and search, and on the far end the actions.
 * On a phone the title and the actions share the first row and the tools take their own row under it.
 * From tablet width it stays at the top while the page scrolls.
 */
export function TopBar({ title, level = 1, tools, end, className }: { title: string; level?: 1 | 2; tools?: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <header className={cx("z-2 flex min-w-0 flex-wrap items-center gap-x-3 border-b border-line bg-canvas tablet:sticky tablet:top-0 tablet:h-bar tablet:flex-nowrap tablet:px-5", className)}>
      <div className="flex min-h-bar min-w-0 items-center pl-3 tablet:pl-0">
        <Heading level={level} size="heading" className="max-w-full">
          {title}
        </Heading>
      </div>
      {tools === undefined ? null : (
        <div className="order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 border-t border-line px-3 py-2 tablet:order-2 tablet:flex-1 tablet:basis-0 tablet:flex-nowrap tablet:border-t-0 tablet:p-0">
          {tools}
        </div>
      )}
      {end === undefined ? null : <div className="order-2 ml-auto flex max-w-full min-w-0 items-center gap-2 pr-3 tablet:order-3 tablet:pr-0">{end}</div>}
    </header>
  );
}
