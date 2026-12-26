import { expect, test, type Page, type Route } from "@playwright/test";
import { z } from "zod";
import { presetsOf, SETTINGS_GROUPS, SETTINGS_GROUP_KEYS } from "../platform/settings";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4: the Advanced, Studio defaults and Modules settings pages. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const groups = SETTINGS_GROUP_KEYS.map((key) => ({
  key,
  fields: z.toJSONSchema(SETTINGS_GROUPS[key].schema as z.ZodType<unknown>, { unrepresentable: "any" }).properties,
  defaults: SETTINGS_GROUPS[key].defaults,
}));

/** Answers the settings reads with the seed values and keeps what a save sends. */
async function mock(page: Page): Promise<unknown[]> {
  const saved: unknown[] = [];
  await page.route("**/api/admin/settings-form", (route) => json(route, { ok: true, groups }));
  await page.route("**/api/admin/settings/*", (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop() as keyof typeof SETTINGS_GROUPS;
    if (route.request().method() === "PUT") {
      saved.push(route.request().postDataJSON());
      return json(route, { ok: true });
    }
    return json(route, { ok: true, settings: SETTINGS_GROUPS[key].defaults });
  });
  return saved;
}

test("Studio defaults saves what was typed, and only when something changed", async ({ page }) => {
  const saved = await mock(page);
  await openPage(page, "/admin/settings/studio-defaults", { width: 1280 }, "light");
  const part = page.getByRole("form", { name: "Microphone and jingle pads" });
  await expect(part).toBeVisible();
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(save).toHaveCount(0);
  await page.getByLabel("Number of jingle pads").fill("12");
  await save.click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(saved).toEqual([{ ...SETTINGS_GROUPS.studioDefaults.defaults, padCount: 12 }]);
});

test("Advanced opens a group, refuses a word for a number, and asks before unsaved changes are left", async ({ page }) => {
  const saved = await mock(page);
  await openPage(page, "/admin/settings/advanced", { width: 1280 }, "light");
  await page.getByText("Crossfades", { exact: true }).click();
  const fade = page.getByLabel("Crossfade (ms)", { exact: true });
  await fade.fill("soon");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter a number from 0 to 120000.")).toBeVisible();
  expect(saved).toEqual([]);
  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/advanced$/);
  await page.getByRole("button", { name: "Reset crossfades to defaults" }).click();
  await expect(fade).toHaveValue(String(SETTINGS_GROUPS.transitions.defaults.crossfadeMs));
});

test("a ready-made choice changes only what the choices differ in", async ({ page }) => {
  const saved = await mock(page);
  await page.route("**/api/admin/settings-form", (route) => json(route, { ok: true, groups: groups.map((group) => ({ ...group, presets: presetsOf(group.key) })) }));
  await page.route("**/api/admin/settings/storage", (route) => {
    if (route.request().method() !== "PUT") return json(route, { ok: true, settings: { ...SETTINGS_GROUPS.storage.defaults, primaryEnabled: false } });
    saved.push(route.request().postDataJSON());
    return json(route, { ok: true });
  });
  await openPage(page, "/admin/settings/advanced", { width: 1280 }, "light");
  await page.getByText("File storage", { exact: true }).click();
  await page.getByRole("radio", { name: /Warn early/ }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  const warn = presetsOf("storage")[1]?.values as { warnAtPercent: number };
  expect(saved).toEqual([{ ...SETTINGS_GROUPS.storage.defaults, primaryEnabled: false, warnAtPercent: warn.warnAtPercent }]);
});

test("a settings page names a number's range on leaving the box, and can go back to the shipped values", async ({ page }) => {
  const saved = await mock(page);
  await openPage(page, "/admin/settings/advanced", { width: 1280 }, "light");
  await page.getByText("Waiting for an answer", { exact: true }).click();
  const limit = page.getByLabel("Request time limit (seconds)");
  await limit.fill("500");
  await limit.blur();
  await expect(page.getByText("Enter a number from 1 to 120.")).toBeVisible();
  await page.getByRole("button", { name: "Reset waiting for an answer to defaults" }).click();
  await expect(limit).toHaveValue(String(SETTINGS_GROUPS.station.defaults.requestTimeoutSeconds));
  expect(saved).toEqual([]);
});

test("Enter names the range, and Sign out asks before unsaved changes are lost", async ({ page }) => {
  await mock(page);
  let signedOut = 0;
  await page.route("**/api/auth/session", (route) => json(route, { ok: true, user: { role: "admin", username: "boss" } }));
  await page.route("**/api/auth/sign-out", (route) => {
    signedOut += 1;
    return json(route, { success: true });
  });
  await openPage(page, "/admin/settings/advanced", { width: 1280 }, "light");
  await page.getByText("Waiting for an answer", { exact: true }).click();
  const limit = page.getByLabel("Request time limit (seconds)");
  await limit.fill("500");
  await limit.press("Enter");
  await expect(page.getByText("Enter a number from 1 to 120.")).toBeVisible();
  // The mock takes the save, so type something new to have an unsaved change again.
  await limit.fill("40");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  const question = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(question).toBeVisible();
  expect(signedOut).toBe(0);
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(question).toHaveCount(0);
  expect(signedOut).toBe(1);
});

test("Back with unsaved changes asks, and after leaving the next Back goes further back", async ({ page }) => {
  await mock(page);
  await openPage(page, "/admin", { width: 1280 }, "light");
  const menu = page.getByRole("navigation", { name: "Main" }).first();
  await menu.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Rotation" }).first().click();
  const before = await page.evaluate(() => window.history.length);
  await page.getByLabel("Same artist again after (minutes)").fill("5");
  await page.goBack();
  const question = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(question).toBeVisible();
  await expect(page).toHaveURL(/\/rotation$/);
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).not.toHaveURL(/\/rotation$/);
  expect(await page.evaluate(() => window.history.length)).toBe(before);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/rotation$/);
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`the open Advanced groups fit without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await mock(page);
      await openPage(page, "/admin/settings/advanced", { width }, theme);
      for (const title of ["Request limits", "Requests", "Embedded player"]) await page.getByText(title, { exact: true }).click();
      await expect(page.getByRole("button", { name: "Reset embedded player to defaults" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Reset request limits to defaults" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test("the Settings menu entry opens Station, and Back does not return to it", async ({ page }) => {
  await mock(page);
  await openPage(page, "/admin", { width: 1280 }, "light");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/station$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/admin$/);
});

test("a request limit names the range of each of its boxes", async ({ page }) => {
  const saved = await mock(page);
  await openPage(page, "/admin/settings/advanced", { width: 1280 }, "light");
  for (const group of await page.locator("details").all()) await group.evaluate((element) => ((element as HTMLDetailsElement).open = true));
  const box = page.locator('input[name$=":windowSeconds"]').first();
  await expect(box).toHaveAccessibleDescription(/From \d+ to \d+\./);
  await box.fill("9999999");
  await box.blur();
  await expect(box).toHaveAccessibleDescription(/Enter a number from \d+ to \d+\./);
  expect(saved).toEqual([]);
});
