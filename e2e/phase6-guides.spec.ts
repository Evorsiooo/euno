import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** The in-page setup guides: they open beside what they explain and never move or cover it. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function open(page: Page, width: number): Promise<void> {
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets: [] }));
  await page.route("**/api/admin/settings/storage", (route) => json(route, { ok: true, settings: { primaryEnabled: true, primaryPriority: 0, primarySoftCapBytes: 10_000_000_000, maxAddedTargets: 5, warnAtPercent: 90 } }));
  await openPage(page, "/admin/settings/storage", { width, height: 800 }, "light");
}

const guide = (page: Page) => page.getByRole("region", { name: "Guide" });

test("opening the guide beside a page moves no field", async ({ page }) => {
  await open(page, 1280);
  const field = page.getByLabel("Most storages that can be added");
  const before = await field.boundingBox();
  await expect(guide(page)).toHaveCount(0);
  await page.getByRole("button", { name: "How to set this up" }).click();
  await expect(guide(page)).toContainText("Make a bucket");
  expect(await field.boundingBox()).toEqual(before);
  const panel = (await guide(page).boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(before!.x + before!.width);
  // The rule to paste carries this station's own address.
  await expect(guide(page)).toContainText(new URL(page.url()).origin);
  await page.getByRole("button", { name: "Close guide" }).focus();
  await page.keyboard.press("Escape");
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "How to set this up" })).toBeFocused();
});

test("on a phone every field can be scrolled above the guide", async ({ page }) => {
  await open(page, 375);
  await page.getByRole("button", { name: "How to set this up" }).click();
  const field = page.getByLabel("Say storage is nearly full at (percent)");
  await field.evaluate((element) => element.scrollIntoView({ block: "start" }));
  const [box, panel] = [(await field.boundingBox())!, (await guide(page).boundingBox())!];
  expect(box.y + box.height).toBeLessThanOrEqual(panel.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Close guide" }).click();
  await expect(guide(page)).toHaveCount(0);
});

for (const width of [375, 1280]) {
  test(`the Add storage panel's guide leaves its form in sight at ${width}px`, async ({ page }) => {
    await open(page, width);
    await page.getByRole("button", { name: "Add storage" }).first().click();
    const form = page.getByRole("form", { name: "Add storage" });
    const account = form.getByLabel("Account ID");
    const before = await account.boundingBox();
    await page.getByRole("dialog").getByRole("button", { name: "How to set this up" }).click();
    await expect(guide(page)).toContainText("Make a key");
    await account.scrollIntoViewIfNeeded();
    const [box, panel] = [(await account.boundingBox())!, (await guide(page).boundingBox())!];
    if (width >= 1280) {
      expect(box).toEqual(before);
      expect(panel.x + panel.width).toBeLessThanOrEqual(box.x);
    } else expect(box.y + box.height).toBeLessThanOrEqual(panel.y);
  });
}
