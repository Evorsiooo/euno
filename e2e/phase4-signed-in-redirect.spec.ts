import { expect, test } from "@playwright/test";
import { openPage } from "./uiHelpers";

/** ux-spec 3.6: someone already signed in does not see the sign-in form. The session read is answered by the test. */

const HINT = "euno:signed-in";

test("a signed-in person opening the sign-in page goes home, and Back does not bounce", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => route.fulfill({ json: { ok: true, user: { username: "ada", role: "admin" } } }));
  await openPage(page, "/schedule", { width: 1280 }, "light");
  await page.evaluate((key) => window.localStorage.setItem(key, "1"), HINT);
  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/admin$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/schedule$/);
});

test("a session that has ended leaves the form up", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => route.fulfill({ status: 401, json: { ok: false } }));
  await openPage(page, "/schedule", { width: 375 }, "light");
  await page.evaluate((key) => window.localStorage.setItem(key, "1"), HINT);
  const asked = page.waitForResponse("**/api/auth/session");
  await page.goto("/sign-in");
  await asked;
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("an address carrying a hand-over token is not sent on, for the sign-in and hand-over screens", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => route.fulfill({ json: { ok: true, user: { username: "ada", role: "admin" } } }));
  await openPage(page, "/schedule", { width: 1280 }, "light");
  await page.evaluate((key) => window.localStorage.setItem(key, "1"), HINT);
  for (const path of ["/sign-in", "/sign-in/sso"]) {
    await page.goto(`${path}#token=abc`);
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(new RegExp(`${path}$`));
  }
});
