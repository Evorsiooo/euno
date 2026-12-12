import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";

export type NoticeTone = "info" | "synced" | "warn" | "error";

const TONE: Record<NoticeTone, string> = {
  info: "bg-accent-soft",
  synced: "bg-synced-soft",
  warn: "bg-warn-soft",
  error: "bg-error-soft",
};

const ICON_TONE: Record<NoticeTone, string> = {
  info: "text-accent",
  synced: "text-synced",
  warn: "text-warn",
  error: "text-error",
};

const ICON: Record<NoticeTone, IconName> = { info: "info", synced: "synced", warn: "warn", error: "error" };

/**
 * Inline message. Errors use role="alert" (announced at once); everything else role="status"
 * (announced politely). Do not move focus to it (WCAG 4.1.3). Keep the text vague about the
 * system and clear about the next step (design guide section 4).
 */
export function Notice({ tone, title, children, className }: { tone: NoticeTone; title?: string; children: ReactNode; className?: string }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("flex min-w-0 gap-3 rounded-surface p-4 text-fg", TONE[tone], className)}>
      <Icon name={ICON[tone]} className={cx("mt-0.5 size-5 shrink-0", ICON_TONE[tone])} />
      <div className="min-w-0 break-words">
        {title === undefined ? null : <p className="font-semibold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
