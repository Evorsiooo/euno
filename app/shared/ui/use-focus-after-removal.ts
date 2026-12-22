import { useEffect } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** How many earlier focused controls are remembered: enough to get from inside a dialog back to the row that opened it. */
const REMEMBERED = 8;

/** Where an element sits: each parent up to the page, with the child's place in it. */
type Place = readonly { readonly parent: Element; readonly index: number }[];
type Held = { readonly element: HTMLElement; readonly place: Place };

function placeOf(element: Element): Place {
  const place: { parent: Element; index: number }[] = [];
  for (let node = element; node.parentElement !== null; node = node.parentElement) {
    place.push({ parent: node.parentElement, index: Array.prototype.indexOf.call(node.parentElement.children, node) });
  }
  return place;
}

/**
 * The first control at or after where the removed one was, in the closest part of the screen that is still there, else the
 * one before it. Null once that would mean the whole page area.
 */
function neighbour(place: Place): HTMLElement | null {
  for (const { parent, index } of place) {
    if (!parent.isConnected) continue;
    if (parent.id === "main" || parent === document.body || parent.querySelector("#main") !== null) return null;
    const inside = (nodes: Element[]) => nodes.flatMap((node) => [...(node.matches(FOCUSABLE) ? [node] : []), ...node.querySelectorAll(FOCUSABLE)]) as HTMLElement[];
    const children = Array.from(parent.children);
    const found = inside(children.slice(index))[0] ?? inside(children.slice(0, index)).at(-1);
    if (found !== undefined) return found;
  }
  return null;
}

/**
 * Newest first: the control itself if it is still there (the one that opened a dialog), else its neighbour. A control
 * inside a closed dialog has neither, so the one before it answers. The page area is the last resort.
 */
function handOn(history: readonly Held[]): void {
  for (const { element, place } of [...history].reverse()) {
    const target = element.isConnected ? element : neighbour(place);
    target?.focus({ preventScroll: true });
    if (target !== null && document.activeElement === target) return;
  }
  document.getElementById("main")?.focus({ preventScroll: true });
}

/**
 * When the control holding focus is removed (a deleted row or account, a removed line), focus would fall back to the top
 * of the page. It moves to the next control instead. Screens that place focus themselves still win.
 */
export function useFocusAfterRemoval(): void {
  useEffect(() => {
    let history: Held[] = [];
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) history = [...history.slice(1 - REMEMBERED), { element: event.target, place: placeOf(event.target) }];
    };
    // A click on something that takes no focus is the person leaving: nothing to hand on.
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(FOCUSABLE) === null) history = [];
    };
    const lost = () => {
      const last = history.at(-1);
      return last !== undefined && !last.element.isConnected && (document.activeElement === null || document.activeElement === document.body);
    };
    let waiting = 0;
    // Two frames first: a closing dialog gives focus back to its button itself, a moment after it is gone.
    const observer = new MutationObserver(() => {
      if (waiting !== 0 || !lost()) return;
      waiting = requestAnimationFrame(() => {
        waiting = requestAnimationFrame(() => {
          waiting = 0;
          if (lost()) handOn(history);
        });
      });
    });
    document.addEventListener("focusin", onFocus);
    document.addEventListener("pointerdown", onPointer, true);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("pointerdown", onPointer, true);
      observer.disconnect();
      cancelAnimationFrame(waiting);
    };
  }, []);
}
