import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "./button";
import { ResultLine, type SaveResult } from "./result-notice";
import { useUnsavedForm } from "./unsaved";

type Props = {
  dirty: boolean;
  saving: boolean;
  result: SaveResult;
  blocked?: boolean;
  describedBy?: string;
  onDiscard: () => void;
  /** The screen already asks before it is left with this form unsaved, so it is not asked a second time. */
  guarded?: boolean;
};

/** What one form on the page has told the bar. */
type Part = Props & { submit: () => void };

const parts = new Map<object, Part>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Put this inside every settings form. It draws nothing: it tells the one bar at the foot of the window (`SaveDock`)
 * what the form holds, and the bar's "Save changes" submits each changed form. The form counts as unsaved while `dirty`
 * (see `UnsavedPrompt`). The hidden button is what lets Enter still submit the form.
 */
export function SaveBar(props: Props) {
  useUnsavedForm(props.guarded !== true && props.dirty);
  const button = useRef<HTMLButtonElement>(null);
  const [key] = useState(() => ({}));
  useLayoutEffect(() => {
    parts.set(key, { ...props, submit: () => button.current?.form?.requestSubmit() });
    changed();
  });
  useEffect(
    () => () => {
      parts.delete(key);
      changed();
    },
    [key],
  );
  return props.dirty || props.saving ? <button ref={button} type="submit" hidden disabled={props.blocked === true || props.saving} /> : null;
}

/** A failure is said before a success, so one form's "Saved." never hides that another's did not. */
function said(all: readonly Part[], open: readonly Part[]): SaveResult {
  const results = all.map((part) => part.result);
  if (results.includes("failed")) return "failed";
  if (results.includes("invalid")) return "invalid";
  return open.length === 0 && results.includes("saved") ? "saved" : null;
}

/**
 * The one way settings are saved: a bar across the foot of the page, in the same place on every screen, that appears
 * once something has changed. What the last save came to is said in it. Mounted once by the shell.
 */
export function SaveDock() {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const all = [...parts.values()];
  const open = all.filter((part) => part.dirty || part.saving);
  const saving = open.some((part) => part.saving);
  // A form that cannot be saved yet does not stop the others; it stays in the bar.
  const ready = open.filter((part) => part.dirty && part.blocked !== true);
  const stuck = saving || (ready.length === 0 && open.some((part) => part.blocked === true));
  const why = open.find((part) => part.blocked === true)?.describedBy;
  const result = said(all, open);
  const shown = open.length > 0 || result !== null;
  return (
    <div className={shown ? "save-dock sticky bottom-3 z-2 mx-3 mb-3 flex min-h-bar min-w-0 max-w-180 flex-wrap items-center gap-2 rounded-surface bg-ink px-3 py-2 text-ink-fg shadow-overlay tablet:mx-6" : "flex flex-col"}>
      {/* Always on the page, so that "Saved." arriving in it is announced. */}
      {/* On a phone a message takes its own row, so it does not squeeze the buttons off the screen. */}
      <div aria-live="polite" className={result !== null && open.length > 0 ? "w-full min-w-0 tablet:mr-auto tablet:w-auto" : "mr-auto min-w-0"}>
        <ResultLine result={result} />
      </div>
      {open.length === 0 ? null : (
        <div role="group" aria-label="Unsaved changes" className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
          {/* A phone has no room for the words beside the two buttons; they are still read out. */}
          <span className="sr-only min-w-0 font-medium tablet:not-sr-only tablet:mr-auto">Unsaved changes</span>
          <Button variant="quiet" className="shrink-0 whitespace-nowrap !text-ink-fg hover:!text-fg" onClick={() => open.forEach((part) => part.onDiscard())} disabled={saving} focusableWhenDisabled>
            Discard
          </Button>
          <Button variant="primary" className="shrink-0 whitespace-nowrap" onClick={() => ready.forEach((part) => part.submit())} disabled={stuck} focusableWhenDisabled aria-describedby={why}>
            {saving ? "Saving" : "Save changes"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** A save's own message, brought into view: the button that caused it is in the bar, which may be far from it. */
export function Seen({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: a newer browser returns a promise here, which an effect must not hand back.
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div ref={box} className="min-w-0 scroll-mb-20">
      {children}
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
