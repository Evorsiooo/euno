import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** The in-page setup guides: each part stands by the fields it explains, and never covers them. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function open(page: Page, width: number): Promise<void> {
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets: [] }));
  await page.route("**/api/admin/settings/storage", (route) => json(route, { ok: true, settings: { primaryEnabled: true, primaryPriority: 0, primarySoftCapBytes: 10_000_000_000, maxAddedTargets: 5, warnAtPercent: 90 } }));
  await openPage(page, "/admin/settings/storage", { width, height: 800 }, "light");
}

const notes = (page: Page) => page.getByRole("note", { name: /^Guide: / });
const toggle = (page: Page) => page.getByRole("button", { name: "How to set this up" });

test("on a wide screen each part of the guide stands beside its settings", async ({ page }) => {
  await open(page, 1280);
  const field = page.getByLabel("Most storages that can be added");
  const before = (await field.boundingBox())!;
  await expect(notes(page)).toHaveCount(0);
  await toggle(page).click();
  const note = notes(page).first();
  await expect(note).toBeVisible();
  const [box, panel] = [(await field.boundingBox())!, (await note.boundingBox())!];
  expect(panel.x).toBeGreaterThanOrEqual(box.x);
  expect(box.x).toBe(before.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Close the guide" }).focus();
  await page.keyboard.press("Escape");
  await expect(notes(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
});

test("on a phone the guide is part of the page and covers no field", async ({ page }) => {
  await open(page, 375);
  await toggle(page).click();
  await expect(notes(page).first()).toBeVisible();
  const field = page.getByLabel("Say storage is nearly full at (percent)");
  await field.scrollIntoViewIfNeeded();
  const box = (await field.boundingBox())!;
  for (const note of await notes(page).all()) {
    const panel = (await note.boundingBox())!;
    expect(panel.y + panel.height <= box.y || panel.y >= box.y + box.height).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Close the guide" }).click();
  await expect(notes(page)).toHaveCount(0);
});

for (const width of [375, 1280]) {
  test(`the Add storage panel explains its fields where they are at ${width}px`, async ({ page }) => {
    await open(page, width);
    await page.getByRole("button", { name: "Add storage" }).first().click();
    const form = page.getByRole("form", { name: "Add storage" });
    await form.getByLabel("Account ID").fill("kept");
    await page.getByRole("dialog").getByRole("button", { name: "How to set this up" }).click();
    await expect(page.getByRole("dialog")).toContainText("Make a key");
    // Opening the guide keeps what was typed.
    await expect(form.getByLabel("Account ID")).toHaveValue("kept");
    for (const note of await page.getByRole("dialog").getByRole("note").all()) {
      const panel = (await note.boundingBox())!;
      const box = (await form.getByLabel("Account ID").boundingBox())!;
      const apartAcross = panel.x >= box.x + box.width || panel.x + panel.width <= box.x;
      const apartDown = panel.y >= box.y + box.height || panel.y + panel.height <= box.y;
      expect(apartAcross || apartDown).toBe(true);
    }
  });
}

test("on Advanced, turning the guide on opens what it explains", async ({ page }) => {
  await page.route("**/api/admin/connections", (route) =>
    json(route, { ok: true, connections: [{ id: "botCheck", title: "Bot check", about: "Keys.", sensitive: true, configured: false, readable: true, fields: [{ name: "siteKey", label: "Site key", secret: false, optional: false, set: false, value: "" }] }] }),
  );
  await page.route("**/api/admin/settings-form", (route) => json(route, { ok: true, groups: [] }));
  await openPage(page, "/admin/settings/advanced", { width: 1280, height: 800 }, "light");
  await toggle(page).click();
  await expect(notes(page).first()).toBeVisible();
});
