import { expect, type Locator } from "@playwright/test";

/**
 * Clicks, and clicks again only when Linux WebKit dropped the press. In CI it now and then hands a press on a control
 * near the bottom of the window to the bare page, although the page itself says the control is there (in the failed runs
 * `elementFromPoint` named the button while the event's target was `<html>`). Nothing of ours ran, so pressing again is
 * safe. A press that reaches anything else is never repeated, so a control that does nothing still fails its test.
 */
export async function press(target: Locator): Promise<void> {
  const page = target.page();
  await expect(async () => {
    await page.evaluate(() => {
      delete document.documentElement.dataset.pressLost;
      addEventListener("click", (event) => { if (event.target === document.documentElement) document.documentElement.dataset.pressLost = "yes"; }, { capture: true, once: true });
    });
    await target.click();
    expect(await page.evaluate(() => document.documentElement.dataset.pressLost), "the browser dropped the press").toBeUndefined();
  }).toPass({ timeout: 15_000 });
}
