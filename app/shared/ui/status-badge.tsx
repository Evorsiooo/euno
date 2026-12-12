import { cx } from "./cx";
import { Icon, type IconName } from "./icons";

export type Signal = "on-air" | "synced" | "warn" | "error";

const TONE: Record<Signal, string> = {
  "on-air": "bg-on-air text-on-air-fg",
  synced: "bg-synced text-synced-fg",
  warn: "bg-warn text-warn-fg",
  error: "bg-error text-error-fg",
};

const ICON: Record<Signal, IconName> = {
  "on-air": "on-air",
  synced: "synced",
  warn: "warn",
  error: "error",
};

/**
 * A state shown as colour, icon and a word together, never colour alone (WCAG 1.4.1).
 * The word is required. Use it for ON AIR, synced, a warning or an error.
 */
export function StatusBadge({ signal, children, className }: { signal: Signal; children: string; className?: string }) {
  return (
    <span className={cx("inline-flex max-w-full min-w-0 whitespace-nowrap items-center gap-2 rounded-pill px-3 py-1 text-caption font-semibold", TONE[signal], className)}>
      <Icon name={ICON[signal]} className="size-4 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}
