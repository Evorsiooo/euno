import { expect, test } from "@playwright/test";
import { openPage } from "./uiHelpers";

/** A listener's page never asks for Studio, upload or Admin code (ADR 0003). Asked of the dev server, file by file. */
const NOT_FOR_LISTENERS = /\/app\/(features\/(studio|library|library-upload|playlists|users|setup|storage|limits|audit|history|schedule-admin|station-settings|look-settings|voice-settings|advanced-settings|modules-page|updates)|widgets\/(live-page|library-page|admin-overview|overview))\//;

for (const path of ["/", "/schedule", "/replays"]) {
  test(`${path} downloads nothing made for the Studio or Admin`, async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    await openPage(page, path, { width: 1280, height: 800 }, "light");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
    // These pages keep asking the server, so there is no quiet moment to wait for.
    await page.waitForTimeout(1_500);
    expect(asked.filter((url) => url.includes("/app/App.tsx"))).not.toHaveLength(0);
    expect(asked.filter((url) => NOT_FOR_LISTENERS.test(url))).toEqual([]);
  });
}

const barAsked = /\/app\/features\/studio\/ui\/on-air-bar/;

test("a signed-in listener's page does not fetch the On air bar", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("euno:signed-in", "1");
    window.localStorage.setItem("euno:listener", "1");
  });
  await page.route("**/api/auth/session", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, user: { username: "lee", role: "listener" } }) }));
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await openPage(page, "/", { width: 1280, height: 800 }, "light");
  await page.waitForTimeout(1_500);
  expect(asked.filter((url) => barAsked.test(url))).toEqual([]);
});

test("the site stays up when the On air bar cannot be fetched", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("euno:signed-in", "1"));
  await page.route(barAsked, (route) => route.abort());
  await openPage(page, "/schedule", { width: 320, height: 700 }, "light");
  await expect(page.getByText("Some controls could not load.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
