import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 4: the Storage settings page. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const main = { id: "primary", provider: "s3", enabled: true, usedBytes: 2_340_000_000, softCapBytes: 10_000_000_000 };
const settings = { primaryEnabled: true, primaryPriority: 0, primarySoftCapBytes: 10_000_000_000 };

async function mock(page: Page, targets = [main]): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets }));
  await page.route("**/api/admin/storage/test", (route) => {
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true, connected: false });
  });
  await page.route("**/api/admin/settings/storage", (route) => {
    if (route.request().method() !== "PUT") return json(route, { ok: true, settings });
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true });
  });
  return sent;
}

test("shows what is used, tests the connection and saves a new cap", async ({ page }) => {
  const sent = await mock(page);
  await openPage(page, "/admin/settings/storage", { width: 1280 }, "light");
  await expect(page.getByText("2.3 GB used of 10 GB, estimated by Euno.")).toBeVisible();
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("Could not connect. Check the details and try again.")).toBeVisible();
  await page.getByLabel("Stop uploading at (GB)").fill("8.5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent).toEqual([{ targetId: "primary" }, { ...settings, primarySoftCapBytes: 8_500_000_000 }]);
});

test("says when there is no storage", async ({ page }) => {
  await mock(page, []);
  await openPage(page, "/admin/settings/storage", { width: 375 }, "dark");
  await expect(page.getByText("No storage yet")).toBeVisible();
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`fits without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await mock(page);
      await openPage(page, "/admin/settings/storage", { width }, theme);
      await expect(page.getByRole("button", { name: "Test connection" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}
