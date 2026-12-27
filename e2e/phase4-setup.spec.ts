import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 1 part E: the setup checklist on the Admin Overview. The route is answered by the test. */

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
type Mock = { items: { id: string; done: boolean | null }[]; fail: boolean };
const fresh = (over: Partial<Mock> = {}): Mock => ({ items: [{ id: "admin", done: true }, { id: "limits", done: false }, { id: "from-the-future", done: false }], fail: false, ...over });

async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await page.route("**/api/admin/setup", (route) => (mock.fail ? json(route, 503, { ok: false }) : json(route, 200, { ok: true, items: mock.items })));
  await page.route("**/api/now-playing", (route) => json(route, 200, { ok: true, nowPlaying: { mode: "auto_dj", track: { title: "Night Drive", artist: "The Lanterns" }, voiceLive: false } }));
  await page.route("**/api/schedule", (route) => json(route, 200, { ok: true, shows: [] }));
  await page.route("**/api/history/recent", (route) => json(route, 200, { ok: true, entries: [] }));
  await page.route("**/api/admin/usage", (route) => json(route, 200, { ok: true, overview: { rows: [], settings: {} }, limits: [], presets: [] }));
  await page.route("**/api/admin/storage", (route) => json(route, 200, { ok: true, targets: [] }));
  await openPage(page, "/admin", { width, height: 800 }, theme);
}

test.describe("setup checklist", () => {
  test("lists the steps, ticks the done ones in words, marks the next one and skips an unknown one", async ({ page }) => {
    await open(page, fresh());
    await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    const steps = page.getByRole("list", { name: "Setup steps" }).getByRole("listitem");
    await expect(steps).toHaveCount(2);
    await expect(steps.nth(0)).toContainText("Create the admin account");
    await expect(steps.nth(0).getByRole("link")).toContainText("done");
    await expect(steps.nth(1).getByRole("link")).toContainText("next step");
    await expect(steps.nth(1)).toContainText("Tick the free plans you use, so you are warned in time.");
  });

  test("a step that could not be checked says so on its own line", async ({ page }) => {
    await open(page, fresh({ items: [{ id: "admin", done: true }, { id: "storage", done: null }, { id: "limits", done: false }] }));
    const steps = page.getByRole("list", { name: "Setup steps" }).getByRole("listitem");
    await expect(steps.nth(1)).toContainText("Could not check this step.");
    await expect(steps.nth(2).getByRole("link")).toContainText("next step");
  });

  test("a step is a link to its screen and works from the keyboard", async ({ page }) => {
    await open(page, fresh());
    const link = page.getByRole("link", { name: /Choose your limits/ });
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/settings\/limits$/);
    await expect(page.getByRole("heading", { level: 1, name: "Limits and usage" })).toBeVisible();
  });

  test("when everything is done the list is replaced by one line, and the page menu can show it again", async ({ page }) => {
    await open(page, fresh({ items: [{ id: "admin", done: true }, { id: "limits", done: true }] }));
    await expect(page.getByText("Setup is complete.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Setup steps" })).toHaveCount(0);
    await page.getByRole("button", { name: "Show setup checklist" }).click();
    await expect(page.getByRole("list", { name: "Setup steps" })).toBeVisible();
    await page.getByRole("button", { name: "Hide setup checklist" }).click();
    await expect(page.getByRole("list", { name: "Setup steps" })).toHaveCount(0);
  });

  test("a failed read says so plainly and Try again works", async ({ page }) => {
    const mock = fresh({ fail: true });
    await open(page, mock);
    await expect(page.getByRole("alert")).toContainText("Could not load the setup steps");
    mock.fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("list", { name: "Setup steps" })).toBeVisible();
  });
});

test("the station's state sits under the setup steps, each list with a way to act", async ({ page }) => {
  await open(page, fresh());
  await expect(page.getByRole("region", { name: "On air" })).toContainText("Night Drive");
  await expect(page.getByRole("region", { name: "Coming up" })).toContainText("No shows scheduled.");
  await expect(page.getByRole("region", { name: "Recently played" })).toContainText("Nothing has played yet.");
  await page.getByRole("button", { name: "History" }).click();
  await expect(page).toHaveURL(/\/admin\/history$/);
});

test.describe("setup checklist layout", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`no sideways scroll at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, fresh(), width, theme);
        await expect(page.getByRole("list", { name: "Setup steps" })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});
