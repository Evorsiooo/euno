import type { ComponentProps } from "react";
import { cx } from "./cx";

/**
 * Edge-to-edge table for lists (at least 28 rem wide, so on a phone it scrolls sideways in its own wrapper rather than squeezing columns) (songs, users, logs). The page region around it supplies the width; it scrolls
 * sideways on narrow screens instead of the page doing so. Rows separate by one thin line, the header row is
 * tinted and stays at the top while the page scrolls, and rows tint on hover. No outer frame, no stacked borders.
 */
export function Table({ className, ...rest }: ComponentProps<"table">) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className={cx("w-full min-w-dialog border-collapse text-left text-caption", className)} {...rest} />
    </div>
  );
}

export function TableHead(props: ComponentProps<"thead">) {
  return <thead {...props} />;
}

export function TableBody(props: ComponentProps<"tbody">) {
  return <tbody {...props} />;
}

/** `selected` tints the row (and marks it for screen readers); a selected row must also say so in words or a mark. */
export function TableRow({ className, selected, ...rest }: ComponentProps<"tr"> & { selected?: boolean }) {
  return (
    <tr
      aria-selected={selected === undefined ? undefined : selected}
      className={cx("border-b border-line hover:bg-control-hover", selected === true ? "bg-accent-soft" : "bg-surface", className)}
      {...rest}
    />
  );
}

export function TableHeaderCell({ className, scope = "col", numeric, ...rest }: ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      scope={scope}
      className={cx("sticky top-0 min-h-touch border-b border-line bg-surface-muted px-3 py-2 text-caption font-semibold whitespace-nowrap text-fg-muted", numeric === true && "text-right", className)}
      {...rest}
    />
  );
}

/** `numeric` right-aligns and uses equal-width digits where the font has them. */
export function TableCell({ className, numeric, ...rest }: ComponentProps<"td"> & { numeric?: boolean }) {
  return <td className={cx("min-h-touch px-3 py-3 break-words text-fg", numeric === true && "text-right tabular-nums", className)} {...rest} />;
}
