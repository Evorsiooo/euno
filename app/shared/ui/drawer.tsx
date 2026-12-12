import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import type { ReactElement, ReactNode } from "react";
import { IconButton } from "./button";

/**
 * Panel that slides in from the left edge, for the navigation on a phone. Focus moves in, Tab stays inside,
 * Escape and the close button close it, and focus returns to the control that opened it. It is a modal panel
 * (the page behind is inert), built on the headless Drawer. Swiping it away is a bonus, never the only way out.
 */
export function Drawer({
  trigger,
  title,
  closeLabel,
  open,
  onOpenChange,
  children,
}: {
  trigger: ReactElement;
  title: string;
  closeLabel: string;
  /** Pass both `open` and `onOpenChange` when the content must close the drawer itself (for example after choosing a menu entry). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <BaseDrawer.Root swipeDirection="left" open={open} onOpenChange={onOpenChange}>
      <BaseDrawer.Trigger render={trigger} />
      <BaseDrawer.Portal>
        <BaseDrawer.Backdrop className="fixed inset-0 bg-overlay-scrim motion-fade data-starting-style:opacity-0 data-ending-style:opacity-0" />
        <BaseDrawer.Viewport className="fixed inset-0 flex items-stretch justify-start">
          <BaseDrawer.Popup className="flex h-full w-72 max-w-full flex-col overflow-y-auto overscroll-contain border-r border-line bg-canvas text-fg shadow-overlay motion-slide data-starting-style:-translate-x-full data-ending-style:-translate-x-full">
            <div className="flex min-w-0 items-center justify-between gap-3 border-b border-line px-4 py-2">
              <BaseDrawer.Title className="min-w-0 text-title font-semibold break-anywhere">{title}</BaseDrawer.Title>
              <BaseDrawer.Close render={<IconButton label={closeLabel} icon="close" />} />
            </div>
            <BaseDrawer.Content className="flex min-w-0 flex-1 flex-col">{children}</BaseDrawer.Content>
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.Portal>
    </BaseDrawer.Root>
  );
}
