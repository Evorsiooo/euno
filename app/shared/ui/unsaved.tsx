import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Button } from "./button";
import { Dialog } from "./dialog";
import { useLeaveGuard } from "./use-leave-guard";

/** The forms holding unsaved changes. One list for the page, so one question is asked however many forms are open. */
const forms = new Set<RefObject<boolean>>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** While `dirty`, this form counts as unsaved: `UnsavedPrompt` asks before the screen is left or the tab closed. */
export function useUnsavedForm(dirty: boolean): void {
  // Also kept as of the latest render, so a tab closed right after "Saved." is not asked about.
  const form = useRef(dirty);
  form.current = dirty;
  useEffect(() => {
    if (!dirty) return undefined;
    forms.add(form);
    changed();
    return () => {
      forms.delete(form);
      changed();
    };
  }, [dirty]);
}

/** Mounted once by the shell. Asks "Leave without saving?" while any form is unsaved. */
export function UnsavedPrompt() {
  const dirty = useSyncExternalStore(subscribe, () => forms.size > 0, () => false);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  useLeaveGuard(dirty, (carryOn) => setLeave(() => carryOn), () => [...forms].some((form) => form.current));
  return (
    <Dialog open={leave !== null} onOpenChange={(open) => (open ? undefined : setLeave(null))} title="Leave without saving?" description="Your changes have not been saved." closeLabel="Keep editing">
      <Button
        variant="danger"
        className="self-start"
        onClick={() => {
          setLeave(null);
          leave?.();
        }}
      >
        Leave without saving
      </Button>
    </Dialog>
  );
}
