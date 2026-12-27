import type { ComponentProps } from "react";
import { cx } from "./cx";

/** Heading above a run of nav items ("Radio", "People"): small, quiet words with no line, so they sort the menu without competing with it. */
export function NavGroup({ label, first = false, className, ...rest }: Omit<ComponentProps<"p">, "children"> & { label: string; /** Heads the menu, so no line is drawn above it. */ first?: boolean }) {
  return <p className={cx("px-2.5 pb-0.5 text-caption text-fg-muted select-none", first ? "pt-1" : "pt-3", className)} {...rest}>{label}</p>;
}

/**
 * One link in the side navigation. The current page gets a white fill, a thin outline, bold text and an accent bar,
 * and aria-current, so it never relies on colour alone.
 */
export function NavItem({ current = false, className, ...rest }: ComponentProps<"a"> & { current?: boolean }) {
  return (
    <a
      aria-current={current ? "page" : undefined}
      className={cx(
        "relative flex min-h-touch-small min-w-0 items-center gap-2.5 rounded-control border px-2.5 py-1 text-body break-anywhere select-none",
        current
          ? "border-line bg-surface font-semibold text-fg before:absolute before:top-1.5 before:bottom-1.5 before:-left-2 before:w-0.75 before:rounded-pill before:bg-accent"
          : "border-transparent font-medium text-fg-nav hover:bg-control-hover hover:text-fg",
        className,
      )}
      {...rest}
    />
  );
}
