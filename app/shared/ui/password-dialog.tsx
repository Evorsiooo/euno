import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useLayoutEffect, useState, useSyncExternalStore, type FormEvent, type ReactElement } from "react";
import { Button } from "./button";
import { BACKDROP, BODY, POPUP, TITLE, VIEWPORT } from "./dialog";
import { TextField } from "./field";
import { Notice } from "./notice";

export type PasswordDialogProps = {
  /** The button that opens it. Leave it out to open it from state with `open` and `onOpenChange`. */
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Names what is being done, for example "Install version 1.2.0?". */
  title: string;
  description: string;
  confirmLabel: string;
  tone?: "danger" | "primary";
  /** Does the thing. Answers null when done, which closes the popup, or what to say when it did not work. */
  onConfirm: (password: string) => Promise<string | null>;
};

/** The popups asked for, oldest first. Only the oldest is shown, so one save of several things asks one at a time. */
const queue: object[] = [];
const listeners = new Set<() => void>();
const changedQueue = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function useTurn(wanted: boolean): boolean {
  const [key] = useState(() => ({}));
  useLayoutEffect(() => {
    if (!wanted) return;
    queue.push(key);
    changedQueue();
    return () => {
      queue.splice(queue.indexOf(key), 1);
      changedQueue();
    };
  }, [wanted, key]);
  const first = useSyncExternalStore(subscribe, () => queue[0] === key);
  return wanted && first;
}

/**
 * The one way a sensitive change asks for the person's password: a popup over the page when they ask for the change,
 * never a box standing in the page. Nothing typed is kept once it closes.
 */
export function PasswordDialog({ trigger, open, onOpenChange, title, description, confirmLabel, tone = "primary", onConfirm }: PasswordDialogProps) {
  const [own, setOwn] = useState(false);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = useTurn(open ?? own);
  const change = (next: boolean) => {
    // Closing would not stop what is already on its way.
    if (busy && !next) return;
    setPassword("");
    setProblem(null);
    setOwn(next);
    onOpenChange?.(next);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // A popup is inside the form it was opened from, as React sees it.
    event.stopPropagation();
    if (password === "" || busy) return;
    setBusy(true);
    let answer: string | null;
    try {
      answer = await onConfirm(password);
    } catch {
      answer = "Something went wrong. Try again.";
    } finally {
      setBusy(false);
    }
    if (answer === null) change(false);
    else setProblem(answer);
  };
  return (
    <BaseDialog.Root open={shown} onOpenChange={change}>
      {trigger === undefined ? null : <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={BACKDROP} />
        <BaseDialog.Viewport className={VIEWPORT}>
          <BaseDialog.Popup className={POPUP}>
            <BaseDialog.Title className={TITLE}>{title}</BaseDialog.Title>
            <BaseDialog.Description className={BODY}>{description}</BaseDialog.Description>
            <form onSubmit={(event) => void submit(event)} noValidate aria-label="Confirm with your password" className="flex min-w-0 flex-col gap-3">
              <TextField label="Your Euno password" name="confirm-password" type="password" autoComplete="current-password" value={password} onChange={(e) => (setProblem(null), setPassword(e.target.value))} />
              {problem === null ? null : <Notice tone="error">{problem}</Notice>}
              <div className="flex flex-wrap justify-end gap-3">
                <BaseDialog.Close render={<Button variant="secondary" disabled={busy}>Cancel</Button>} />
                <Button type="submit" variant={tone} disabled={busy || password === ""} focusableWhenDisabled>
                  {confirmLabel}
                </Button>
              </div>
            </form>
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
