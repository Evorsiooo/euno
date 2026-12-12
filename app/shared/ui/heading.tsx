import type { ComponentProps } from "react";
import { cx } from "./cx";

const SIZE = {
  display: "text-display",
  heading: "text-heading",
  title: "text-title",
} as const;

export type HeadingSize = keyof typeof SIZE;

/**
 * Page and section titles (same typeface as the rest, larger and tighter). Pick the level for the document outline
 * (h1 to h4) and the size for the look; the two are separate on purpose.
 */
export function Heading({
  level = 2,
  size = "heading",
  className,
  ...rest
}: Omit<ComponentProps<"h2">, "children"> & { level?: 1 | 2 | 3 | 4; size?: HeadingSize; children: string }) {
  const Tag = `h${level}` as const;
  return <Tag className={cx("min-w-0 font-display font-semibold break-anywhere text-fg", SIZE[size], className)} {...rest} />;
}
