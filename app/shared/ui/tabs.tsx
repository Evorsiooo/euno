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
  variant = "line",
  onValueChange,
}: {
  items: readonly TabItem[];
  label: string;
  defaultId?: string;
  variant?: "line" | "segmented";
  onValueChange?: (id: string) => void;
}) {
  const first = items[0]?.id;
  const segmented = variant === "segmented";
  return (
    <BaseTabs.Root
      defaultValue={defaultId ?? first}
      onValueChange={onValueChange === undefined ? undefined : (value) => onValueChange(String(value))}
      className={cx("flex flex-col", segmented ? "max-w-full min-w-0" : "min-w-0 gap-4")}
    >
      <BaseTabs.List
        aria-label={label}
        className={cx(
          "flex min-w-0 overflow-x-auto",
          segmented ? "min-h-touch items-stretch gap-1 rounded-control border border-line bg-surface-muted p-1" : "gap-2 border-b border-line p-1",
        )}
      >
        {items.map((item) => (
          <BaseTabs.Tab
            key={item.id}
            value={item.id}
            className={cx(
              "shrink-0 px-3 text-body font-semibold select-none",
              segmented
                ? "flex min-w-touch items-center justify-center rounded-control border border-transparent text-fg-muted hover:text-fg data-active:border-line data-active:bg-surface data-active:text-fg"
                : "min-h-touch rounded-t-control text-fg-muted hover:text-fg data-active:border-b-2 data-active:border-ink data-active:text-fg",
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
