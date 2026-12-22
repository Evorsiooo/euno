import { expect, test, type Page, type Route } from "@playwright/test";
import { z } from "zod";
import { SETTINGS_GROUPS, SETTINGS_GROUP_KEYS } from "../platform/settings";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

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
  const save = part.getByRole("button", { name: "Save changes" });
  await expect(save).toHaveAttribute("aria-disabled", "true");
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

test("Modules says there are none", async ({ page }) => {
  await openPage(page, "/admin/settings/modules", { width: 375 }, "light");
  await expect(page.getByText("No modules yet")).toBeVisible();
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
