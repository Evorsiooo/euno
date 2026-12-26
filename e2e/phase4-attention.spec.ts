import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** The "Needs attention" list on the Admin Overview. Every answer is the test's. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const counted = (metric: string, label: string, state: string) => ({ source: { provider: "cloudflare-d1", metric, label, unit: "rows", window: "day" }, decision: { used: 5, state } });
const store = (usedBytes: number, id = "one", enabled = true) => ({ id, provider: "r2", name: null, usable: true, enabled, usedBytes, softCapBytes: 100 });

async function open(page: Page, rows: unknown[], stores: unknown[], width = 1280) {
  await page.route("**/api/admin/setup", (route) => json(route, { ok: true, items: [{ id: "admin", done: true }] }));
  await page.route("**/api/admin/usage", (route) => json(route, { ok: true, overview: { rows, settings: {} }, limits: [], presets: [] }));
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets: stores }));
  await openPage(page, "/admin", { width, height: 800 }, "light");
}

const list = (page: Page) => page.getByRole("region", { name: "Needs attention" });

test("says so when nothing needs anyone", async ({ page }) => {
  await open(page, [counted("db.rows_read", "Rows read", "ok")], [store(10)]);
  await expect(list(page)).toContainText("Nothing needs you right now.");
});

test("lists full storage and limits that are near or reached, each with a way to its settings", async ({ page }) => {
  await open(page, [counted("db.rows_read", "Rows read", "soft"), counted("db.rows_written", "Rows written", "hard")], [store(100)], 375);
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await expect(list(page)).toContainText("Storage is full");
  await expect(list(page)).toContainText("Near the limit");
  await expect(list(page)).toContainText("At the limit");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await list(page).getByRole("link", { name: /Storage is full/ }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/storage$/);
});

for (const [name, stores] of [
  ["another store has room", [store(100), store(10, "two")]],
  ["only a switched-off store is full", [store(10), store(100, "two", false)]],
] as const) {
  test(`does not call storage full when ${name}`, async ({ page }) => {
    await open(page, [], [...stores]);
    await expect(list(page)).toContainText("Nothing needs you right now.");
  });
}

test("says storage is full once when every switched-on store is", async ({ page }) => {
  await open(page, [], [store(100), store(120, "two")]);
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await expect(list(page)).toContainText("Storage is full");
});

test("each row of the other lists opens the screen that handles it", async ({ page }) => {
  const now = Date.now();
  await page.route("**/api/now-playing*", (route) => json(route, { ok: true, nowPlaying: { mode: "auto_dj", track: { title: "Night Drive", artist: "Band", coverUrl: null } } }));
  await page.route("**/api/history/recent*", (route) => json(route, { ok: true, entries: [{ startedAtUtcMs: now - 60_000, title: "Earlier song", artist: "Band" }] }));
  await page.route("**/api/schedule*", (route) => json(route, { ok: true, timezone: "UTC", shows: [{ showId: "s1", title: "Evening show", hosts: [], startUtcMs: now + 3_600_000, endUtcMs: now + 7_200_000 }] }));
  await open(page, [], [store(10)]);
  for (const [region, name, path] of [
    ["On air", /Night Drive/, "/studio"],
    ["Coming up", /Evening show/, "/admin/schedule"],
    ["Recently played", /Earlier song/, "/admin/history"],
  ] as const) {
    await expect(page.getByRole("region", { name: region }).getByRole("link", { name })).toHaveAttribute("href", path);
  }
  await page.getByRole("region", { name: "Recently played" }).getByRole("link", { name: /Earlier song/ }).click();
  await expect(page).toHaveURL(/\/admin\/history$/);
});

test("says when a plan the station uses changed its limits", async ({ page }) => {
  await page.route("**/api/admin/setup", (route) => json(route, { ok: true, items: [{ id: "admin", done: true }] }));
  const preset = { id: "daily-free", name: "Daily, free plan", provider: "daily", checkedOn: "2026-12-30", sourceUrl: "https://www.daily.co/pricing/webrtc-infrastructure", inUse: false, changes: [{ label: "Voice minutes", unit: "minutes", window: "month", kind: "stop", from: 10_000, to: 8_000 }] };
  await page.route("**/api/admin/usage", (route) => json(route, { ok: true, overview: { rows: [], settings: {} }, limits: [], presets: [preset] }));
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets: [store(10)] }));
  await openPage(page, "/admin", { width: 375, height: 800 }, "dark");
  await expect(list(page)).toContainText("Daily, free plan: limits changed");
  await list(page).getByRole("link", { name: /limits changed/ }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/limits$/);
});
