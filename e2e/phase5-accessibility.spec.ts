import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { allRoutes, routePath } from "../app/navigation/registry";
import { SCREENS, show } from "./stationMock";
import { MODULE_ONLY_PATHS } from "./stationModules";
import { THEMES } from "./uiHelpers";
import { press } from "./press";

/**
 * What a machine can check for someone who uses a screen reader, on every screen: names on controls, labels on fields,
 * landmarks, headings and contrast (axe-core rules for WCAG 2.2 A and AA, and its best practices). It does not replace a
 * pass with a real screen reader.
 */
/** A person's row in Users: the initials beside the name are hidden from a screen reader, and the scan reads them anyway. */
const HIDDEN_INITIALS = 'button[aria-label="Manage anna"]';

async function scan(page: Page, path: string, where: string): Promise<void> {
  const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  const faults = found.violations.map((v) => ({ rule: v.id, at: v.nodes.map((n) => n.target.join(" ")).filter((at) => !(v.id === "label-content-name-mismatch" && at === HIDDEN_INITIALS)), where }));
  // The embedded player is one card inside someone else's page, which has its own main heading.
  expect(faults.filter((f) => f.at.length > 0 && !(path === "/embed" && f.rule === "page-has-heading-one"))).toEqual([]);
}

for (const screen of SCREENS) {
  test(`${screen.path} has no accessibility fault a scan can find`, async ({ page }) => {
    for (const theme of THEMES) {
      for (const width of [375, 1280]) {
        await show(page, screen, width, theme, true);
        await scan(page, screen.path, `${width}px, ${theme}`);
        // Every screen says what it is, once.
        if (screen.path !== "/embed") await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        await expect(page.getByRole("main")).toHaveCount(1);
      }
    }
  });
}

test("the Now playing sheet has no accessibility fault a scan can find", async ({ page }) => {
  for (const theme of THEMES) {
    await show(page, SCREENS.find((s) => s.path === "/schedule")!, 375, theme, true);
    await press(page.getByRole("region", { name: "Player" }).getByRole("button", { name: "Open now playing" }));
    await expect(page.getByRole("dialog")).toBeVisible();
    await scan(page, "/schedule", theme);
  }
});

test("the scan walks every screen the app has", () => {
  const scanned = SCREENS.map((s) => s.path.split(/[?#]/)[0]);
  expect(allRoutes().map(routePath).filter((path) => !scanned.includes(path) && path !== "/admin/settings" && !MODULE_ONLY_PATHS.includes(path))).toEqual([]);
});
