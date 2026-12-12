import type { ComponentProps } from "react";
import { cx } from "./cx";

export type SurfaceTone = "raised" | "sunken";

const TONE: Record<SurfaceTone, string> = {
  raised: "border border-line bg-surface",
  sunken: "bg-surface-muted",
};

/**
 * One container with one separating cue: one hairline border on the raised tone, a tone step on the sunken one. No shadow or gradient stacked
 * (One-Surface Rule). Do not put a Surface inside a Surface.
 */
export function Surface({ tone = "raised", className, ...rest }: ComponentProps<"div"> & { tone?: SurfaceTone }) {
  return <div className={cx("min-w-0 rounded-surface p-4", TONE[tone], className)} {...rest} />;
}
