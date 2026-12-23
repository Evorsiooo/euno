import { useEffect, useRef, useState } from "react";
import { Button } from "./button";
import { ResultNotice, type SaveResult } from "./result-notice";
import { useUnsavedForm } from "./unsaved";

type Props = { dirty: boolean; saving: boolean; result: SaveResult; blocked?: boolean; describedBy?: string; onDiscard: () => void };

/**
 * A form with this bar counts as unsaved while `dirty` (see `UnsavedPrompt`).
 *
 * The one way a settings form is saved: a bar that appears once something has changed and stays in view at the foot of
 * the window, with the way back beside the way forward. What the last save came to is said right above it, so it is seen
 * wherever the page is scrolled. It goes last inside the form, so its button submits it.
 */
export function SaveBar({ dirty, saving, result, blocked = false, describedBy, onDiscard }: Props) {
  useUnsavedForm(dirty);
  const open = dirty || saving;
  // "Saved." is about what was saved: once something is typed again it would contradict the bar.
  const said = open && result === "saved" ? null : result;
  return (
    // Stuck for the result too: after a save from high up the page it is still in view.
    <div className={open || said !== null ? "sticky bottom-3 z-2 mt-4 flex min-w-0 flex-col items-center gap-2 *:max-w-full" : "flex flex-col"}>
      {/* Always on the page, so that "Saved." arriving in it is announced. */}
      <div aria-live="polite" className="max-w-full">
        <ResultNotice result={said} />
      </div>
      {open ? (
        <div role="group" aria-label="Unsaved changes" className="**:focus-visible:outline-ink-fg flex w-full min-w-0 flex-wrap items-center justify-end gap-2 rounded-surface bg-ink py-1.5 pr-1.5 pl-1.5 text-ink-fg shadow-overlay tablet:w-auto tablet:pl-4">
          {/* A phone has no room for the words beside the two buttons; they are still read out. */}
          <span className="sr-only min-w-0 truncate font-medium tablet:not-sr-only tablet:mr-3">Unsaved changes</span>
          <Button variant="quiet" className="mr-auto shrink-0 whitespace-nowrap text-ink-fg hover:bg-transparent hover:text-ink-fg hover:underline tablet:mr-0" onClick={onDiscard} disabled={saving} focusableWhenDisabled>
            Discard
          </Button>
          <Button type="submit" variant="primary" className="shrink-0 whitespace-nowrap" disabled={saving || blocked} focusableWhenDisabled aria-describedby={describedBy}>
            {saving ? "Saving" : "Save changes"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * What is saved, for a form to compare with what is typed. It starts as what was read, and becomes what was sent once
 * the save worked. Call `sending` with the values as the form hands them over.
 */
export function useBaseline<T>(initial: T, result: SaveResult): { readonly baseline: T; readonly dirty: (draft: T) => boolean; readonly sending: (draft: T) => void } {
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
