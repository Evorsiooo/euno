import { expect, test, type Page, type Route } from "@playwright/test";
import { signedIn } from "./sessionMock";
import { openPage } from "./uiHelpers";

/** Phase 5: the Import module's part of the Modules page, on and off. The reads are answered by the test. */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function stub(page: Page, enabled: readonly string[]) {
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, settings: { modules: { enabled }, homepage: { blocks: [], links: [] } } }));
  await page.route("**/api/admin/settings/modules", (route) => json(route, { ok: true, settings: { enabled } }));
  await page.route("**/api/admin/settings/module-importers", (route) => json(route, { ok: true, settings: {}, form: { key: "module-importers", fields: {}, defaults: {} } }));
  await page.route("**/api/modules/importers/keys", (route) => (enabled.includes("importers") ? json(route, { ok: true, keys: [] }) : json(route, { ok: false }, 404)));
}

test("switched off, it offers neither moving nor keys", async ({ page }) => {
  await signedIn(page);
  await stub(page, []);
  await openPage(page, "/admin/settings/modules", { width: 375, height: 900 }, "light");
  await page.getByText("Import settings").click();
  // The module's two parts stay away while it is off: one line says why, and nothing fails to load.
  await expect(page.getByText("Turn the module on and save first.")).toHaveCount(1);
  await expect(page.getByText(/Could not load/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start moving" })).toHaveCount(0);
});

test("switched on, it offers both", async ({ page }) => {
  await signedIn(page);
  await stub(page, ["importers"]);
  await openPage(page, "/admin/settings/modules", { width: 375, height: 900 }, "light");
  await page.getByText("Import settings").click();
  await expect(page.getByRole("button", { name: "Start moving" })).toBeVisible();
  await expect(page.getByText("No keys yet.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
