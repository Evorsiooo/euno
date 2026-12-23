import { expect, test } from "@playwright/test";
import { openPage, SHOWCASE_PATH } from "./uiHelpers";

// TEMPORARY: finds out where the focus is when "Dialog 3" fails in WebKit. Removed before merge.
for (let copy = 0; copy < 6; copy += 1) {
  test(`diag dialog focus ${copy}`, async ({ page, browserName }) => {
    test.skip(browserName !== "webkit");
    test.setTimeout(240_000);
    const state = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        const d = document.querySelector('[role="dialog"]');
        return { inside: d?.contains(a) ?? false, active: a?.outerHTML.slice(0, 120), hasFocus: document.hasFocus() };
      });
    const frame = () =>
      page.evaluate(() => Promise.race([new Promise((r) => requestAnimationFrame(() => r("frame"))), new Promise((r) => setTimeout(() => r("no frame in 1s"), 1000))]));
    let stuck = 0;
    for (let round = 0; round < 25 && stuck < 3; round += 1) {
      await openPage(page, SHOWCASE_PATH, { width: 375, height: 800 }, "light");
      const trigger = page.getByRole("button", { name: "Dialog 3", exact: true });
      await trigger.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect.poll(async () => (await state()).inside).toBe(true);
      for (let i = 0; i < 8; i += 1) {
        await page.keyboard.press(i % 3 === 2 ? "Shift+Tab" : "Tab");
        let ok = false;
        for (let n = 0; n < 20 && !ok; n += 1) {
          ok = (await state()).inside;
          if (!ok) await page.waitForTimeout(100);
        }
        if (!ok) {
          stuck += 1;
          const before = await state();
          const got = await frame();
          const after = await state();
          console.log("DIAG", JSON.stringify({ copy, round, i, before, got, after }));
          break;
        }
      }
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
    }
    console.log("DIAG done", copy, "stuck", stuck);
  });
}
