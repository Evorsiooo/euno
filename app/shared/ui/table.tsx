import type { ComponentProps } from "react";
import { cx } from "./cx";

/**
 * Plain semantic table styling for admin lists. Wrap it in a Surface or a page region; the
 * wrapper scrolls sideways on narrow screens instead of the page doing so. Rows separate by
 * one hairline, no stacked borders.
 */
export function Table({ className, ...rest }: ComponentProps<"table">) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className={cx("w-full min-w-0 border-collapse text-left text-caption", className)} {...rest} />
    </div>
  );
}

export function TableHead(props: ComponentProps<"thead">) {
  return <thead {...props} />;
}

export function TableBody(props: ComponentProps<"tbody">) {
  return <tbody {...props} />;
}

export function TableRow({ className, ...rest }: ComponentProps<"tr">) {
  return <tr className={cx("border-b border-line", className)} {...rest} />;
}

export function TableHeaderCell({ className, scope = "col", ...rest }: ComponentProps<"th">) {
  return <th scope={scope} className={cx("px-3 py-2 text-caption font-semibold tracking-wide text-fg-muted uppercase", className)} {...rest} />;
}

export function TableCell({ className, ...rest }: ComponentProps<"td">) {
  return <td className={cx("min-h-touch px-3 py-3 break-anywhere text-fg", className)} {...rest} />;
}
