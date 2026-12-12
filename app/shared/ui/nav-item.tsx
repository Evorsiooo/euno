import type { ComponentProps } from "react";
import { cx } from "./cx";

/** Small group label above a run of nav items ("Radio", "Network"). */
export function NavGroup({ label, className, ...rest }: Omit<ComponentProps<"p">, "children"> & { label: string }) {
  return <p className={cx("px-3 pt-4 pb-1 text-caption text-fg-muted", className)} {...rest}>{label}</p>;
}

/**
 * One link in the side navigation. The current page gets a white fill, a thin outline and bold text,
 * and aria-current, so it never relies on colour alone.
 */
export function NavItem({ current = false, className, ...rest }: ComponentProps<"a"> & { current?: boolean }) {
  return (
    <a
      aria-current={current ? "page" : undefined}
      className={cx(
        "flex min-h-touch min-w-0 items-center gap-3 rounded-control border px-3 py-2 text-body break-anywhere select-none hover:bg-control-hover hover:text-fg",
        current ? "border-line bg-surface font-semibold text-fg" : "border-transparent font-medium text-fg-muted",
        className,
      )}
      {...rest}
    />
  );
}
