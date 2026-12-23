import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import type { ReactNode } from "react";
import { cx } from "./cx";

export type TabItem = { id: string; label: string; content?: ReactNode };

/**
 * Tabs on the headless Tabs: arrow keys move between tabs, the panel is linked to its tab.
 * "line" (default) puts an underline on the current tab, for tabs that sit above their content.
 * "segmented" is a compact pill group for a top bar (Songs, Playlists, Collections): leave `content`
 * out and show the matching content yourself, driven by `onValueChange`.
 */
export function Tabs({
  items,
  label,
  defaultId,
  value,
  variant = "line",
  onValueChange,
}: {
  items: readonly TabItem[];
  label: string;
  defaultId?: string;
  /** Set to control the current tab from outside (for example to reset it). */
  value?: string;
  variant?: "line" | "segmented";
  onValueChange?: (id: string) => void;
}) {
  const first = items[0]?.id;
  const segmented = variant === "segmented";
  return (
    <BaseTabs.Root
      {...(value === undefined ? { defaultValue: defaultId ?? first } : { value })}
      onValueChange={onValueChange === undefined ? undefined : (value) => onValueChange(String(value))}
      className={cx("flex flex-col", segmented ? "max-w-full min-w-0" : "min-w-0 gap-4")}
    >
      <BaseTabs.List
        aria-label={label}
        className={cx(
          "flex min-w-0 overflow-x-auto",
          // Segments that do not fit (large text on a phone) take a second line rather than running off the screen.
          segmented ? "flex-wrap items-stretch rounded-control border border-line bg-surface-muted p-0.5" : "gap-2 border-b border-line p-1",
        )}
      >
        {items.map((item) => (
          <BaseTabs.Tab
            key={item.id}
            value={item.id}
            className={cx(
              "shrink-0 px-2.5 text-label whitespace-nowrap select-none",
              segmented
                ? "flex min-h-touch-small flex-1 items-center justify-center rounded-control border border-transparent font-medium text-fg-muted hover:text-fg data-active:border-line data-active:bg-surface data-active:font-semibold data-active:text-fg data-active:shadow-raised"
                : "min-h-touch rounded-t-control font-semibold text-fg-muted hover:text-fg data-active:border-b-2 data-active:border-ink data-active:text-fg",
            )}
          >
            {item.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      {items.map((item) =>
        item.content === undefined ? null : (
          <BaseTabs.Panel key={item.id} value={item.id} className="min-w-0">
            {item.content}
          </BaseTabs.Panel>
        ),
      )}
    </BaseTabs.Root>
  );
}
