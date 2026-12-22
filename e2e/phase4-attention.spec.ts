import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";

/** The "Needs attention" list on the Admin Overview. Every answer is the test's. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const counted = (metric: string, label: string, state: string) => ({ source: { provider: "cloudflare-d1", metric, label, unit: "rows", window: "day" }, decision: { used: 5, state } });
const store = (usedBytes: number) => ({ id: "one", provider: "r2", name: null, usable: true, enabled: true, usedBytes, softCapBytes: 100 });

async function open(page: Page, rows: unknown[], usedBytes: number, width = 1280) {
  await page.route("**/api/admin/setup", (route) => json(route, { ok: true, items: [{ id: "admin", done: true }] }));
  await page.route("**/api/admin/usage", (route) => json(route, { ok: true, overview: { rows, settings: {} }, limits: [], presets: [] }));
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets: [store(usedBytes)] }));
  await openPage(page, "/admin", { width, height: 800 }, "light");
}

const list = (page: Page) => page.getByRole("region", { name: "Needs attention" });

test("says so when nothing needs anyone", async ({ page }) => {
  await open(page, [counted("db.rows_read", "Rows read", "ok")], 10);
  await expect(list(page)).toContainText("Nothing needs you right now.");
});

test("lists full storage and limits that are near or reached, each with a way to its settings", async ({ page }) => {
  await open(page, [counted("db.rows_read", "Rows read", "soft"), counted("db.rows_written", "Rows written", "hard")], 100, 375);
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await expect(list(page)).toContainText("Storage is full");
  await expect(list(page)).toContainText("Near the limit");
  await expect(list(page)).toContainText("At the limit");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await list(page).getByRole("button", { name: "Open Storage is full" }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/storage$/);
});
