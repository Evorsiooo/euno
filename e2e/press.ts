import { expect, type Locator } from "@playwright/test";

/**
 * Clicks, and clicks again only when Linux WebKit dropped the press. In CI it now and then hands the mouse-down or the
 * release of a press near the bottom of the window to the bare page, although the page itself says the control is there
 * (in the failed runs `elementFromPoint` named the button while the event's target was `<html>`). The click then goes to
 * `<html>` and the control never gets it.
 *
 * Only that exact case is pressed again: the click went to `<html>` and, at each moment the press did, the control was
 * still under the pointer. A control that moves away, is covered, or does nothing still fails its test.
 */
export async function press(target: Locator): Promise<void> {
  if (target.page().context().browser()?.browserType().name() !== "webkit") return target.click();
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await target.evaluate((control) => {
      const root = document.documentElement;
      let stillThere = true;
      delete root.dataset.pressLost;
      const watch = (event: Event): void => {
        const { clientX, clientY } = event as MouseEvent;
        if (event.target === root) stillThere &&= control.contains(document.elementFromPoint(clientX, clientY));
        if (event.type !== "click") return;
        if (event.target === root && stillThere) root.dataset.pressLost = "yes";
        for (const type of ["pointerdown", "pointerup", "click"]) removeEventListener(type, watch, true);
      };
      for (const type of ["pointerdown", "pointerup", "click"]) addEventListener(type, watch, true);
    });
    await target.click();
    if ((await target.page().evaluate(() => document.documentElement.dataset.pressLost)) === undefined) return;
  }
  expect(false, "the browser dropped the press three times").toBe(true);
}
