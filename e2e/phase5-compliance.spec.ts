import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { z } from "zod";
import { complianceSettings } from "../modules/compliance/server/settings";
import { fresh, id, json, open } from "./libraryMocks";
import { measureBoxes, measureTargets, measureWidth, openPage, signedIn, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 5: the Legal module's rights part in the Library and its reports on the Modules page. */

const ON = { ok: true, settings: { modules: { enabled: ["analytics", "compliance"] } } };
const API = "**/api/modules/compliance";

async function rights(page: Page, width: number, theme: "light" | "dark"): Promise<unknown[]> {
  await signedIn(page);
  const posts: unknown[] = [];
  let blocked = false;
  await page.route("**/api/station-settings", (route) => json(route, 200, ON));
  await page.route(`${API}/track?*`, (route) => json(route, 200, { ok: true, blocked, isrc: "", label: "" }));
  await page.route(`${API}/track/*`, (route) => {
    const body = route.request().postDataJSON() as { blocked?: boolean };
    posts.push(body);
    blocked = body.blocked ?? blocked;
    return json(route, 200, { ok: true });
  });
  await open(page, fresh(), width, theme);
  await page.getByRole("button", { name: /Morning/ }).first().click();
  await expect(page.getByRole("button", { name: "Take off the air" })).toBeVisible();
  return posts;
}

async function reports(page: Page, width: number, theme: "light" | "dark"): Promise<void> {
  await signedIn(page);
  await page.route("**/api/station-settings", (route) => json(route, 200, ON));
  await page.route("**/api/admin/settings/modules", (route) => json(route, 200, { ok: true, settings: { enabled: ["analytics", "compliance"] } }));
  const fields = z.toJSONSchema(complianceSettings.schema as z.ZodType<unknown>, { unrepresentable: "any" }).properties;
  await page.route("**/api/admin/settings/module-compliance", (route) =>
    json(route, 200, { ok: true, settings: complianceSettings.defaults, form: { key: complianceSettings.key, fields, defaults: complianceSettings.defaults } }),
  );
  const sender = { serviceName: "My Radio", contactName: "", streetAddress: "", cityStateZip: "", phone: "", email: "", category: "A" };
  await page.route(`${API}/report-info?*`, (route) => json(route, 200, { ok: true, hours: 12.5, sender }));
  const play = { startedAtUtcMs: Date.UTC(2026, 10, 2, 10), title: "Morning", artist: "Anna", album: "Day", durationMs: 185_000, isrc: "", label: "", listeners: 4, djName: "" };
  await page.route(`${API}/plays?*`, (route) => json(route, 200, { ok: true, plays: [play], next: null }));
  await openPage(page, "/admin/settings/modules", { width }, theme);
  await page.getByText("Legal settings", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Download report" })).toBeVisible();
}

/** The Library's own row checkboxes are narrower than a touch target on a wide screen; they are not part of this module. */
async function fits(page: Page): Promise<void> {
  expect((await measureWidth(page)).overflowing).toEqual([]);
  expect(await measureBoxes(page)).toEqual([]);
  expect((await measureTargets(page)).filter((found) => !found.detail.includes('"Select '))).toEqual([]);
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`rights in the Library fit at ${width}px, ${theme}`, async ({ page }) => {
      await rights(page, width, theme);
      await fits(page);
    });
    test(`play reports fit at ${width}px, ${theme}`, async ({ page }) => {
      await reports(page, width, theme);
      await fits(page);
    });
  }
}

test("taking a track off the air asks first, and can be undone", async ({ page }) => {
  const posts = await rights(page, 1280, "light");
  await page.getByRole("button", { name: "Take off the air" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Take off the air" }).click();
  await expect(page.getByText("Listeners do not hear this track.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Put back on the air" }).click();
  await expect(page.getByRole("button", { name: "Take off the air" })).toBeVisible();
  expect(posts).toEqual([
    { trackId: id(1), blocked: true },
    { trackId: id(1), blocked: false },
  ]);
});

test("a report downloads as a file made in the browser", async ({ page }) => {
  await reports(page, 1280, "light");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download report" }).click();
  const download = await file;
  expect(download.suggestedFilename()).toMatch(/^plays-.*\.csv$/);
  expect(await readFile(await download.path(), "utf8")).toContain("2026-11-02T10:00:00.000Z,Anna,Morning,Day,,,185,4,");
  await expect(page.getByText("1 play, 12.5 listening hours in total.", { exact: false })).toBeVisible();
});

for (const width of [1280, 1440]) {
  test(`the off-air mark stays inside the Library table with a track open at ${width}px`, async ({ page }) => {
    await signedIn(page);
    await open(page, fresh({ list: fresh().list.map((track, n) => (n === 0 ? { ...track, blocked: true } : track)) }), width);
    await page.getByRole("button", { name: "Edit Morning" }).click();
    await expect(page.getByRole("region", { name: "Edit track" })).toBeVisible();
    const tracks = page.getByRole("region", { name: "Tracks" });
    await expect(tracks.getByText("Off air", { exact: true })).toBeVisible();
    const spill = await tracks.evaluate((box) => box.scrollWidth - box.clientWidth);
    expect(spill).toBeLessThanOrEqual(0);
  });
}
