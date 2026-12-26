import { expect, test } from "@playwright/test";
import { SCREENS, show } from "./stationMock";
import { THEMES } from "./uiHelpers";

/**
 * Visual stability (ADR 0005, lock 5): once a screen has its data, nothing on it moves or redraws by itself. Two pictures
 * taken a while apart, with animations switched off, must be the same. No reference pictures are stored.
 */
for (const screen of SCREENS) {
  test(`${screen.path} stays still once loaded`, async ({ page }) => {
    for (const theme of THEMES) {
      for (const width of [375, 1280]) {
        await show(page, screen, width, theme);
        // The caret is hidden once, up front. Playwright's own way restyles every box for each picture, and the repaint
        // can round a button corner a shade differently.
        await page.addStyleTag({ content: "* { caret-color: transparent !important; }" });
        const picture = () => page.screenshot({ animations: "disabled", caret: "initial" });
        const first = await picture();
        await page.waitForTimeout(1_200);
        expect((await picture()).equals(first), `${screen.path} changed by itself at ${width}px, ${theme}`).toBe(true);
      }
    }
  });
}
