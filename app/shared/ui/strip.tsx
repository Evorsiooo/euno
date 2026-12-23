import type { ReactNode } from "react";
import { cx } from "./cx";

/** One thin line of status or selection actions directly under the page bar, the full width of the screen. */
export function Strip({ tone = "plain", className, children, ...rest }: { tone?: "plain" | "accent" | "warn"; className?: string; children: ReactNode; role?: string; "aria-label"?: string }) {
  return (
    <div
      className={cx("flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2 break-anywhere tablet:px-5", tone === "accent" ? "bg-accent-soft" : tone === "warn" ? "bg-warn-soft" : "bg-surface", className)}
      {...rest}
    >
      {children}
    </div>
  );
}
