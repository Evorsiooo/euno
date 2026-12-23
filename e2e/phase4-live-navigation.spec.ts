import { expect, test, type Page } from "@playwright/test";
import { fresh, goLive, onAir, open } from "./liveHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** ADR 0004 decision 3: moving around the app never ends a live show. */

/** Moves as a link inside the app does: the address changes and the page is not loaded again. */
const moveTo = (page: Page, path: string) =>
  page.evaluate((to) => {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);

test("a live show stays on air through public and admin pages", async ({ page }) => {
  const mock = fresh({ role: "admin" });
  let renewed = 0;
  await open(page, mock);
  await page.route("**/api/studio/lease/renew", async (route) => {
    renewed += 1;
    await route.fallback();
  });
  await goLive(page);
  for (const path of ["/", "/schedule", "/admin/library", "/admin/settings/station"]) {
    await moveTo(page, path);
    const before = renewed;
    // The studio's claim on the show is still being renewed from here.
    await expect.poll(() => renewed, { timeout: 15_000 }).toBeGreaterThan(before);
  }
  expect(mock.releases).toEqual([]);
  expect(mock.commands).toEqual(["broadcast.start"]);
  await moveTo(page, "/studio");
  await expect(onAir(page)).toBeVisible();
});
