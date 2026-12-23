import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn, signedOut } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 1 part F1: the Station settings page, and the station name shown in the shells and sign-in screens. */

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
type Station = { name: string; tagline: string; timeZone: string; requestTimeoutSeconds: number };
type Mock = { station: Station; puts: Station[]; failLoad: boolean; putStatus: number };
const fresh = (over: Partial<Mock> = {}): Mock => ({
  station: { name: "Radio Test", tagline: "Music all day", timeZone: "Europe/Paris", requestTimeoutSeconds: 15 },
  puts: [], failLoad: false, putStatus: 200, ...over,
});

async function mockStation(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: { station: mock.station } }));
  await page.route("**/api/admin/settings/station", async (route) => {
    if (route.request().method() === "GET") return mock.failLoad ? json(route, 503, { ok: false }) : json(route, 200, { ok: true, settings: mock.station });
    mock.puts.push(JSON.parse(route.request().postData() ?? "{}") as Station);
    if (mock.putStatus === 200) mock.station = mock.puts.at(-1) as Station;
    return json(route, mock.putStatus, { ok: mock.putStatus === 200 });
  });
}
async function open(page: Page, mock: Mock, path = "/admin/settings/station", width = 1280, theme: "light" | "dark" = "light") {
  await mockStation(page, mock);
  await openPage(page, path, { width, height: 800 }, theme);
}

test.describe("station name", () => {
  test("shows the station's own name in the menu, the tab title and the sign-in screen", async ({ page }) => {
    await open(page, fresh(), "/admin/users");
    await expect(page.getByText("Radio Test", { exact: true }).first()).toBeVisible();
    await expect(page).toHaveTitle(/Radio Test/);
    await signedOut(page);
    await page.goto("/sign-in");
    await expect(page.getByText("Radio Test", { exact: true })).toBeVisible();
  });
});

test.describe("Station settings page", () => {
  test("loads the saved values and saves a change", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await expect(page.getByLabel("Station name")).toHaveValue("Radio Test");
    await expect(page.getByLabel("Time zone")).toHaveValue("Europe/Paris");
    await page.getByLabel("Station name").fill("Night Radio");
    await page.getByLabel("Request time limit (seconds)").fill("30");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(mock.puts).toEqual([{ name: "Night Radio", tagline: "Music all day", timeZone: "Europe/Paris", requestTimeoutSeconds: 30 }]);
    await expect(page).toHaveTitle(/Night Radio/);
  });

  test("a refused save says what to check and keeps what was typed", async ({ page }) => {
    const mock = fresh({ putStatus: 400 });
    await open(page, mock);
    await page.getByLabel("Time zone").fill("Mars/Olympus");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toContainText("Check the details and try again.");
    await expect(page.getByLabel("Time zone")).toHaveValue("Mars/Olympus");
  });

  test("a failed save and a time limit that is not a number each say so, and Save can be pressed again", async ({ page }) => {
    const mock = fresh({ putStatus: 503 });
    await open(page, mock);
    await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await page.getByLabel("Station name").fill("Radio Two");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toContainText("Could not save. Try again.");
    await page.getByLabel("Request time limit (seconds)").fill("abc");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toContainText("Check the details and try again.");
    expect(mock.puts).toHaveLength(1);
  });

  test("a failed load shows a plain error with Try again, which works", async ({ page }) => {
    const mock = fresh({ failLoad: true });
    await open(page, mock);
    await expect(page.getByRole("alert")).toContainText("Could not load these settings");
    mock.failLoad = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Station name")).toHaveValue("Radio Test");
  });

  test("the form is reachable by keyboard in reading order and Enter saves", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByLabel("Station name").fill("Radio Two");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    await page.getByLabel("Station name").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Tagline")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Time zone")).toBeFocused();
  });
});

test("Discard puts the saved values back and takes the bar away", async ({ page }) => {
  await open(page, fresh());
  await page.getByLabel("Station name").fill("Typed and dropped");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByLabel("Station name")).toHaveValue("Radio Test");
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
});

test("at 320px the bar keeps each button on one line, and a failed save is said in view", async ({ page }) => {
  await open(page, fresh({ putStatus: 503 }), "/admin/settings/station", 320);
  await page.getByLabel("Station name").fill("Radio Two");
  for (const name of ["Discard", "Save changes"]) expect((await page.getByRole("button", { name }).boundingBox())?.height).toBeLessThan(50);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
});

test.describe("Station settings layout", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`no sideways scroll at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, fresh(), "/admin/settings/station", width, theme);
        await expect(page.getByLabel("Station name")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});
