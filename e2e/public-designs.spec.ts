import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { designNightManifest } from "../modules/design-night/manifest";
import { designListingsManifest } from "../modules/design-listings/manifest";
import { designDesktopManifest } from "../modules/design-desktop/manifest";
import { designStageManifest } from "../modules/design-stage/manifest";
import { SCREENS, show } from "./stationMock";
import { THEMES, WIDTHS } from "./uiHelpers";

/** Every design for the public page: nothing missing, nothing off the side, nothing a scan can fault, and the picker. */

const DESIGNS = [designStageManifest, designNightManifest, designListingsManifest, designDesktopManifest];
const HOME = SCREENS.find((screen) => screen.path === "/")!;
const main = (page: Page) => page.locator("main");

for (const { id, displayName } of DESIGNS) {
  const screen = { ...HOME, path: `/?design=${id}` };

  test(`${displayName}: one Play, the schedule and replays, and no sideways scrolling`, async ({ page }) => {
    for (const width of WIDTHS) {
      await show(page, screen, width, "light");
      await expect(main(page).getByRole("region", { name: "Now playing" }).getByRole("button", { name: "Play", exact: true })).toHaveCount(1);
      await expect(page.locator("#schedule")).toHaveCount(1);
      await expect(page.locator("#replays")).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    }
  });

  test(`${displayName}: no accessibility fault a scan can find`, async ({ page }) => {
    for (const theme of THEMES) {
      for (const width of [375, 1280]) {
        await show(page, screen, width, theme, true);
        const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
        expect(found.violations.map((v) => ({ rule: v.id, at: v.nodes.map((n) => n.target.join(" ")), where: `${width}px ${theme}` }))).toEqual([]);
      }
    }
  });
}

test("Appearance lists the designs, previews the one picked and saves it", async ({ page }) => {
  const saved: unknown[] = [];
  await show(page, SCREENS.find((screen) => screen.path === "/admin/settings/appearance")!, 1280, "light");
  await page.route("**/api/admin/settings/appearance", async (route) => {
    if (route.request().method() === "PUT") saved.push(route.request().postDataJSON());
    await route.fallback();
  });
  const picker = page.getByRole("radiogroup", { name: "Design" });
  await expect(picker.getByRole("radio")).toHaveCount(DESIGNS.length);
  await expect(picker.getByRole("radio", { name: /Stage/ })).toBeChecked();
  await picker.getByRole("radio", { name: /Desktop/ }).click();
  await expect(page.locator('iframe[title="Preview of the public Home"]')).toHaveAttribute("src", `/?design=${designDesktopManifest.id}`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => saved).toContainEqual(expect.objectContaining({ design: designDesktopManifest.id }));
});

test("designs have no switch on the Modules page", async ({ page }) => {
  await show(page, SCREENS.find((screen) => screen.path === "/admin/settings/modules")!, 1280, "light");
  for (const { displayName } of DESIGNS) await expect(page.getByRole("switch", { name: displayName, exact: true })).toHaveCount(0);
});

test("a design that cannot load leaves the station playable", async ({ page }) => {
  await page.route("**/modules/design-desktop/ui/page.tsx*", (route) => route.abort());
  await show(page, { ...HOME, path: `/?design=${designDesktopManifest.id}` }, 375, "light");
  await expect(main(page).getByRole("button", { name: "Play", exact: true })).toHaveCount(1);
});
