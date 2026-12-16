import type { ComponentProps } from "react";
import { cx } from "./cx";

/**
 * Edge-to-edge table for lists (at least 28 rem wide, so on a phone it scrolls sideways in its own wrapper rather than squeezing columns) (songs, users, logs). The page region around it supplies the width; it scrolls
 * sideways on narrow screens instead of the page doing so. Rows separate by one thin line, the header row is
 * tinted (it does not stay pinned: a pinned header needs the screen to scroll the table itself, a screen job), and rows tint on hover. No outer frame, no stacked borders.
 */
export function Table({ className, label, ...rest }: ComponentProps<"table"> & { label: string }) {
  return (
    // The wrapper can scroll sideways, so it takes keyboard focus (arrow keys then scroll it) in every browser, not only
    // in the ones that do this by themselves, and it has a name so a screen reader says what the region is (WCAG 2.1.1).
    <div role="region" aria-label={label} tabIndex={0} className="relative min-w-0 overflow-x-auto">
      <table className={cx("w-full min-w-table border-collapse text-left text-caption", className)} {...rest} />
    </div>
  );
}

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
      className={cx("border-b border-line bg-surface-muted px-3 py-2 text-caption font-semibold whitespace-nowrap text-fg-muted", numeric === true && "text-right", className)}
      {...rest}
    />
  );
}

/** `numeric` right-aligns and uses equal-width digits where the font has them. */
export function TableCell({ className, numeric, ...rest }: ComponentProps<"td"> & { numeric?: boolean }) {
  return <td className={cx("min-h-touch px-3 py-3 break-anywhere text-fg", numeric === true && "text-right tabular-nums", className)} {...rest} />;
}
