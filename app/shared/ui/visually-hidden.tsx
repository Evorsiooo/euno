import type { ComponentProps } from "react";

/** Text for screen readers only, for example the name of a meter. */
export function VisuallyHidden(props: ComponentProps<"span">) {
  return <span className="sr-only" {...props} />;
}
