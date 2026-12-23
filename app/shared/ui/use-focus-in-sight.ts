import { useEffect } from "react";

/** Whether any of the control shows: its middle or a corner is not under something else, or off the screen. */
function inSight(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return true;
  const points = [[box.left + box.width / 2, box.top + box.height / 2], [box.left + 2, box.top + 2], [box.right - 2, box.bottom - 2]];
  return points.some(([x = 0, y = 0]) => {
    const top = document.elementFromPoint(x, y);
    return top !== null && (element.contains(top) || top.contains(element) || element.closest("label")?.contains(top) === true);
  });
}

/**
 * A control reached by keyboard is brought into view when the browser leaves it off the screen or under a bar that
 * stays put (WebKit does, above all with large text). WCAG 2.4.11. Does nothing where the control already shows.
 */
export function useFocusInSight(): void {
  useEffect(() => {
    let frame = 0;
    const onFocus = (event: FocusEvent): void => {
      const element = event.target;
      if (!(element instanceof HTMLElement)) return;
      cancelAnimationFrame(frame);
      // After the browser's own scrolling.
      frame = requestAnimationFrame(() => {
        if (element.matches(":focus-visible") && !inSight(element)) element.scrollIntoView({ block: "center" });
      });
    };
    document.addEventListener("focusin", onFocus);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
}
