import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import type { ReactElement, ReactNode } from "react";
import { Button, IconButton } from "./button";
import { cx } from "./cx";

export const BACKDROP = "fixed inset-0 bg-overlay-scrim motion-fade data-starting-style:opacity-0 data-ending-style:opacity-0";
export const VIEWPORT = "fixed inset-0 flex items-center justify-center p-4";
export const POPUP =
  "flex max-h-full w-full max-w-dialog flex-col gap-4 overflow-y-auto rounded-surface border border-line bg-surface p-5 text-fg shadow-overlay motion-lift data-starting-style:opacity-0 data-ending-style:opacity-0";
// The side panel for creating or editing: full height, the whole screen on a phone. On a wide screen it does not go to the
// far edge: it stands where the page's own column ends (`sheet-near` in index.css).
const SHEET =
  "flex w-full flex-col border-x border-line bg-canvas text-fg shadow-overlay motion-lift data-starting-style:opacity-0 data-ending-style:opacity-0";
// Where it stands: beside what is being edited, or, for what the side menu opens, beside the menu and down by its button.
const PLACE = {
  page: "sheet-near h-full max-w-sheet",
  wide: "sheet-near sheet-wide h-full max-w-sheet desktop:max-w-sheet-guided",
  menu: "sheet-menu max-h-full self-end max-w-sheet-guided tablet:mb-3 tablet:rounded-surface tablet:border-t tablet:border-b",
};
export const TITLE = "text-title font-semibold break-anywhere";
export const BODY = "text-body text-fg-muted break-anywhere";

export type DialogProps = {
  /** The control that opens the dialog (a Button). Leave it out to open the dialog from state with `open` and `onOpenChange`. */
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  /** Short explanation shown under the title and read by screen readers. */
  description?: string;
  /** Label of the close button, for example "Close" or "Done". */
  closeLabel: string;
  children?: ReactNode;
  /** Actions that stay at the bottom of the panel while the body scrolls, the main one last. */
  footer?: ReactNode;
  /** Where the panel stands. "wide" leaves room beside the fields for their guide; "menu" is for what the side menu opens. */
  place?: keyof typeof PLACE;
};

/**
 * The side panel for creating or editing something: full height beside the page's column (the whole screen on a phone), a head
 * with the title and close, a scrolling body and an optional foot. A modal dialog on the headless Dialog: focus moves in, Tab stays inside, Escape closes,
 * focus returns to the trigger (design guide section 5).
 */
export function Dialog({ trigger, open, onOpenChange, title, description, closeLabel, children, footer, place = "page" }: DialogProps) {
  return (
    <BaseDialog.Root {...(open === undefined ? {} : { open })} {...(onOpenChange === undefined ? {} : { onOpenChange: (next: boolean) => onOpenChange(next) })}>
      {trigger === undefined ? null : <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={BACKDROP} />
        <BaseDialog.Viewport className="fixed inset-0 flex justify-start">
          <BaseDialog.Popup className={cx(SHEET, PLACE[place])}>
            <div className="flex min-h-bar shrink-0 items-center gap-2 border-b border-line pr-3 pl-5">
              <BaseDialog.Title className={cx(TITLE, "min-w-0 flex-1")}>{title}</BaseDialog.Title>
              <BaseDialog.Close render={<IconButton label={closeLabel} icon="close" />} />
            </div>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-3 tablet:p-5">
              {description === undefined ? null : (
                <BaseDialog.Description className={BODY}>{description}</BaseDialog.Description>
              )}
              {children}
            </div>
            {footer === undefined ? null : <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-3 py-3 tablet:px-5">{footer}</div>}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

export type ConfirmDialogProps = {
  /** The control that opens it. Leave it out to open the dialog from state with `open` and `onOpenChange`. */
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Names the thing and the result, for example "End the broadcast?". */
  title: string;
  /** What will happen and whether it can be undone. */
  description: string;
  /** Outcome-named action, for example "End broadcast". Never "Yes" or "OK". */
  confirmLabel: string;
  /** Safe way out, for example "Keep broadcasting". It is the first and focused choice. */
  cancelLabel: string;
  onConfirm: () => void;
  /** "danger" for irreversible actions. */
  tone?: "danger" | "primary";
};

/** Confirmation for serious or irreversible actions only (design guide section 3). Never default to the destructive choice. */
export function ConfirmDialog({ trigger, open, onOpenChange, title, description, confirmLabel, cancelLabel, onConfirm, tone = "danger" }: ConfirmDialogProps) {
  return (
    <AlertDialog.Root {...(open === undefined ? {} : { open })} {...(onOpenChange === undefined ? {} : { onOpenChange: (next: boolean) => onOpenChange(next) })}>
      {trigger === undefined ? null : <AlertDialog.Trigger render={trigger} />}
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={BACKDROP} />
        <AlertDialog.Viewport className={VIEWPORT}>
          <AlertDialog.Popup className={POPUP}>
            <AlertDialog.Title className={TITLE}>{title}</AlertDialog.Title>
            <AlertDialog.Description className={BODY}>{description}</AlertDialog.Description>
            <div className="flex flex-wrap justify-end gap-3">
              <AlertDialog.Close render={<Button variant="secondary">{cancelLabel}</Button>} />
              <AlertDialog.Close
                render={
                  <Button variant={tone} onClick={onConfirm}>
                    {confirmLabel}
                  </Button>
                }
              />
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
