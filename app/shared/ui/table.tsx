import type { ComponentProps } from "react";
import { cx } from "./cx";

/**
 * Pass `columns="fixed"` for a list screen: header cells set the column widths, one-line cells use `truncate`,
 * and columns that do not fit a phone are hidden (`PHONE_HIDDEN`).
 *
 * Edge-to-edge table for lists (at least 28 rem wide, so on a phone it scrolls sideways in its own wrapper rather than squeezing columns) (songs, users, logs). The page region around it supplies the width; it scrolls
 * sideways on narrow screens instead of the page doing so. On a wide screen it stops at 75 rem, so the last column of a row
 * is not a screen away from its name. Rows separate by one thin line, the header row is
 * tinted (it does not stay pinned: a pinned header needs the screen to scroll the table itself, a screen job), and rows tint on hover. No outer frame, no stacked borders.
 */
export function Table({ className, label, columns, ...rest }: ComponentProps<"table"> & { label: string; columns?: "fixed" }) {
  if (columns === "fixed") {
    // Columns are set by the header and nothing scrolls sideways, so the header row can stay under the page bar.
    return (
      <div role="region" aria-label={label} className="max-w-300 min-w-0">
        <table className={cx("w-full table-fixed border-collapse text-left text-body desktop:*:first:sticky desktop:*:first:top-below-bar desktop:*:first:z-1", className)} {...rest} />
      </div>
    );
  }
  return (
    // The wrapper can scroll sideways, so it takes keyboard focus (arrow keys then scroll it) in every browser, not only
    // in the ones that do this by themselves, and it has a name so a screen reader says what the region is (WCAG 2.1.1).
    <div role="region" aria-label={label} tabIndex={0} className="relative max-w-300 min-w-0 overflow-x-auto">
      <table className={cx("w-full min-w-table border-collapse text-left text-body", className)} {...rest} />
    </div>
  );
}

/** For a header cell and its body cells that only show from tablet width up. */
export const PHONE_HIDDEN = "hidden tablet:table-cell";

export function TableHead(props: ComponentProps<"thead">) {
  return <thead {...props} />;
}

export function TableBody(props: ComponentProps<"tbody">) {
  return <tbody {...props} />;
}

/** `selected` tints the row. The tint is not enough on its own: a selected row must also say so with a word or a mark (aria-selected is not valid on a plain table row). */
export function TableRow({ className, selected, ...rest }: ComponentProps<"tr"> & { selected?: boolean }) {
  return (
    <tr
      className={cx("border-b border-line hover:bg-control-hover", selected === true ? "bg-accent-soft" : "bg-surface", className)}
      {...rest}
    />
  );
}

export function TableHeaderCell({ className, scope = "col", numeric, ...rest }: ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      scope={scope}
      className={cx("h-8.5 border-b border-line bg-surface-muted px-3 text-caption font-semibold whitespace-nowrap text-fg-muted", numeric === true && "text-right", className)}
      {...rest}
    />
  );
}

/** `numeric` right-aligns and uses equal-width digits where the font has them. `truncate` keeps one line and ends it with an ellipsis. */
export function TableCell({ className, numeric, truncate, ...rest }: ComponentProps<"td"> & { numeric?: boolean; truncate?: boolean }) {
  return <td className={cx("h-11 px-3 text-fg", truncate === true ? "truncate" : "py-1 break-anywhere", numeric === true && "text-right tabular-nums", className)} {...rest} />;
}

/** True when a click on a row was not on one of the row's own controls, so the row itself may act on it. */
export function isRowClick(target: EventTarget): boolean {
  return target instanceof Element && target.closest("button, a, input, label, [role=checkbox]") === null;
}
