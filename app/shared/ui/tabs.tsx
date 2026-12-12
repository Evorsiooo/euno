import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import type { ReactNode } from "react";

export type TabItem = { id: string; label: string; content: ReactNode };

/** Tabs on the headless Tabs: arrow keys move between tabs, the panel is linked to its tab. */
export function Tabs({ items, label, defaultId }: { items: readonly TabItem[]; label: string; defaultId?: string }) {
  const first = items[0]?.id;
  return (
    <BaseTabs.Root defaultValue={defaultId ?? first} className="flex min-w-0 flex-col gap-4">
      <BaseTabs.List aria-label={label} className="flex min-w-0 gap-2 overflow-x-auto border-b border-line p-1">
        {items.map((item) => (
          <BaseTabs.Tab
            key={item.id}
            value={item.id}
            className="min-h-touch shrink-0 rounded-t-control px-4 text-body font-semibold text-fg-muted select-none hover:text-fg data-active:border-b-2 data-active:border-accent data-active:text-fg"
          >
            {item.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      {items.map((item) => (
        <BaseTabs.Panel key={item.id} value={item.id} className="min-w-0">
          {item.content}
        </BaseTabs.Panel>
      ))}
    </BaseTabs.Root>
  );
}
