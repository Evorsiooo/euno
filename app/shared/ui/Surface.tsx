import type { ReactNode } from "react";

export type SurfaceTone = "canvas" | "elevated" | "subtle";

export interface SurfaceProps {
  readonly tone?: SurfaceTone;
  readonly bordered?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

const TONE_CLASSES: Record<SurfaceTone, string> = {
  canvas: "bg-surface-canvas",
  elevated: "bg-surface-elevated",
  subtle: "bg-surface-subtle",
};

/**
 * Implements the One-Surface Rule: containers separate via either a surface
 * tone shift or a single subtle border, never stacked heavy shadows/blurs.
 */
export function Surface({
  tone = "elevated",
  bordered = false,
  className = "",
  children,
}: SurfaceProps) {
  const borderClass = bordered ? "border border-border-subtle" : "";
  return (
    <div className={`min-w-0 rounded-md ${TONE_CLASSES[tone]} ${borderClass} ${className}`}>
      {children}
    </div>
  );
}
