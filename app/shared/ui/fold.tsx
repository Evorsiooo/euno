import type { ReactNode } from "react";
import { Icon } from "./icons";

/**
 * A row that opens: its name, its state and one line about it, with an arrow that turns. What opens sits on a sunken tone,
 * so it is plain which row it belongs to. The one way anything is folded away on a settings page.
 */
export function Fold({ title, about, state, children, open, onToggle }: { title: string; about?: string; state?: string; children: ReactNode; open?: boolean; onToggle: (open: boolean) => void }) {
  return (
    <details className="fold min-w-0 border-b border-line last:border-b-0" {...(open === undefined ? {} : { open })} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary className="flex min-h-touch cursor-pointer items-center gap-3 py-2 break-anywhere">
        <Icon name="next" className="fold-arrow size-4 shrink-0 text-fg-muted" />
        <span className="min-w-0 flex-1">
          <span className="font-semibold text-fg">{title}</span>
          {state === undefined ? null : <span className="text-caption text-fg-muted">{` · ${state}`}</span>}
          {about === undefined || about === "" ? null : <span className="block text-caption text-fg-muted">{about}</span>}
        </span>
      </summary>
      <div className="mb-3 flex min-w-0 flex-col gap-3 rounded-control bg-surface-muted p-3">{children}</div>
    </details>
  );
}
