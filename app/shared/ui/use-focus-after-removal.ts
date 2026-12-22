import { useEffect } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Where an element sits: each parent up to the page, with the child's place in it. */
type Place = readonly { readonly parent: Element; readonly index: number }[];

function placeOf(element: Element): Place {
  const place: { parent: Element; index: number }[] = [];
  for (let node = element; node.parentElement !== null; node = node.parentElement) {
    place.push({ parent: node.parentElement, index: Array.prototype.indexOf.call(node.parentElement.children, node) });
  }
  return place;
}

/**
 * The first control at or after where the removed one was, in the closest part of the screen that is still there, else the
 * one before it. Null once that would mean the whole page area: then the page area itself takes focus.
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
 * When the control holding focus is removed (a deleted row or account, a removed line), focus would fall back to the top
 * of the page. It moves to the next control instead. Screens that place focus themselves still win.
 */
export function useFocusAfterRemoval(): void {
  useEffect(() => {
    let held: { readonly element: Element; readonly place: Place } | null = null;
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Element) held = { element: event.target, place: placeOf(event.target) };
    };
    // A click elsewhere is the person leaving the control: nothing to hand on.
    const onPointer = () => {
      held = null;
    };
    const observer = new MutationObserver(() => {
      if (held === null || held.element.isConnected) return;
      const { place } = held;
      held = null;
      if (document.activeElement !== null && document.activeElement !== document.body) return;
      (neighbour(place) ?? document.getElementById("main"))?.focus({ preventScroll: true });
    });
    document.addEventListener("focusin", onFocus);
    document.addEventListener("pointerdown", onPointer, true);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("pointerdown", onPointer, true);
      observer.disconnect();
    };
  }, []);
}
