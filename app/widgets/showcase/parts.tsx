import type { ReactNode } from "react";
import { Heading } from "../../shared/ui/heading";

/** One labelled example inside the showcase. */
export function Case({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-caption text-fg-muted">{label}</p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A responsive row of examples: one column on a phone, two from tablet width. */
export function Pair({ children }: { children: ReactNode }) {
  return <div className="grid min-w-0 gap-4 tablet:grid-cols-2">{children}</div>;
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Heading level={3} size="title">
        {title}
      </Heading>
      {children}
    </div>
  );
}
