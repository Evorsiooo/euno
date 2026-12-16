import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import type { ReactElement, ReactNode } from "react";
import { Button } from "./button";

const BACKDROP = "fixed inset-0 bg-overlay-scrim motion-fade data-starting-style:opacity-0 data-ending-style:opacity-0";
const VIEWPORT = "fixed inset-0 flex items-center justify-center p-4";
const POPUP =
  "flex max-h-full w-full max-w-dialog flex-col gap-4 overflow-y-auto rounded-surface bg-surface p-6 text-fg shadow-overlay motion-lift data-starting-style:opacity-0 data-ending-style:opacity-0";
const TITLE = "text-title font-semibold break-anywhere";
const BODY = "text-body text-fg-muted break-anywhere";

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
};

/**
 * Modal dialog on the headless Dialog: focus moves in, Tab stays inside, Escape closes,
 * focus returns to the trigger (design guide section 5).
 */
export function Dialog({ trigger, open, onOpenChange, title, description, closeLabel, children }: DialogProps) {
  return (
    <BaseDialog.Root {...(open === undefined ? {} : { open })} {...(onOpenChange === undefined ? {} : { onOpenChange: (next: boolean) => onOpenChange(next) })}>
      {trigger === undefined ? null : <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={BACKDROP} />
        <BaseDialog.Viewport className={VIEWPORT}>
          <BaseDialog.Popup className={POPUP}>
            <BaseDialog.Title className={TITLE}>{title}</BaseDialog.Title>
            {description === undefined ? null : (
              <BaseDialog.Description className={BODY}>{description}</BaseDialog.Description>
            )}
            {children}
            <div className="flex flex-wrap justify-end gap-3">
              <BaseDialog.Close render={<Button variant="secondary">{closeLabel}</Button>} />
            </div>
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

export type ConfirmDialogProps = {
  trigger: ReactElement;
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
export function ConfirmDialog({ trigger, title, description, confirmLabel, cancelLabel, onConfirm, tone = "danger" }: ConfirmDialogProps) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger render={trigger} />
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
