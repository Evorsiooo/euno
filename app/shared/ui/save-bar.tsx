import { useEffect, useRef, useState } from "react";
import { Button } from "./button";

/**
 * The one way a settings form is saved: a bar that appears once something has changed and stays in view at the foot of
 * the window, with the way back beside the way forward. It goes inside the form, so its button submits it.
 */
export function SaveBar({ dirty, saving, blocked = false, describedBy, onDiscard }: { dirty: boolean; saving: boolean; blocked?: boolean; describedBy?: string; onDiscard: () => void }) {
  if (!dirty && !saving) return null;
  return (
    <div role="group" aria-label="Unsaved changes" className="sticky bottom-3 z-2 mt-4 flex w-full max-w-full min-w-0 items-center gap-1 self-center rounded-surface bg-ink py-1.5 pr-1.5 pl-3 tablet:gap-2 tablet:pl-4 text-ink-fg shadow-overlay tablet:w-auto">
      <span className="mr-auto min-w-0 truncate font-medium tablet:mr-3">Unsaved changes</span>
      <Button variant="quiet" className="text-ink-fg hover:bg-transparent hover:text-ink-fg hover:underline" onClick={onDiscard} disabled={saving} focusableWhenDisabled>
        Discard
      </Button>
      <Button type="submit" variant="primary" disabled={saving || blocked} focusableWhenDisabled aria-describedby={describedBy}>
        {saving ? "Saving" : "Save changes"}
      </Button>
    </div>
  );
}

/**
 * What is saved, for a form to compare with what is typed. It starts as what was read, and becomes what was sent once
 * the save worked. Call `sending` with the values as the form hands them over.
 */
export function useBaseline<T>(initial: T, result: string | null): { readonly baseline: T; readonly dirty: (draft: T) => boolean; readonly sending: (draft: T) => void } {
  const [baseline, setBaseline] = useState(initial);
  const sent = useRef(initial);
  useEffect(() => setBaseline(initial), [initial]);
  useEffect(() => {
    if (result === "saved") setBaseline(sent.current);
  }, [result]);
  return {
    baseline,
    dirty: (draft) => JSON.stringify(draft) !== JSON.stringify(baseline),
    sending: (draft) => {
      sent.current = draft;
    },
  };
}
