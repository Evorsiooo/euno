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
  // Opening it may scroll; the layout check reads the page from the top, where the pinned title bar covers nothing.
  await page.evaluate(() => window.scrollTo(0, 0));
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

test("Back still asks about the track after the rights form has nothing left to save, and asks once", async ({ page }) => {
  await rights(page, 1280, "light");
  const pane = page.getByRole("region", { name: "Edit track" });
  await pane.getByLabel("Title").fill("Not saved");
  await pane.getByLabel("Record label").fill("Somewhere");
  await pane.getByLabel("Record label").fill("");
  await page.goBack();
  const question = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(question).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pane.getByLabel("Title")).toHaveValue("Not saved");
  // Both unsaved: one question, and agreeing to it is the end of it.
  await pane.getByLabel("Record label").fill("Somewhere");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(pane).toHaveCount(0);
  // Nothing is left to ask about.
  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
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

test("a period with no plays says so and makes no file", async ({ page }) => {
  await reports(page, 1280, "light");
  await page.route(`${API}/plays?*`, (route) => json(route, 200, { ok: true, plays: [], next: null }));
  await page.getByRole("button", { name: "Download report" }).click();
  await expect(page.getByText("Nothing was played in this period.")).toBeVisible();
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

async function complaints(page: Page, width: number, theme: "light" | "dark"): Promise<unknown[]> {
  await signedIn(page);
  const saved: unknown[] = [];
  const claim = { id: "11111111-1111-4111-8111-111111111111", receivedDay: "2026-12-01", claimant: "Example Records", about: "Morning by Anna", counterDay: "2026-12-04", closed: false };
  await page.route("**/api/station-settings", (route) => json(route, 200, ON));
  await page.route("**/api/modules/analytics/**", (route) => json(route, 404, { ok: false }));
  await page.route(`${API}/claims`, (route) => json(route, 200, { ok: true, claims: [claim] }));
  await page.route(`${API}/claims/save`, (route) => {
    saved.push(route.request().postDataJSON());
    return json(route, 200, { ok: true });
  });
  await openPage(page, "/admin/listeners", { width }, theme);
  await expect(page.getByText("Example Records")).toBeVisible();
  return saved;
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`complaints fit at ${width}px, ${theme}`, async ({ page }) => {
      await complaints(page, width, theme);
      await fits(page);
    });
  }
}

test("a complaint is recorded in its panel", async ({ page }) => {
  const saved = await complaints(page, 1280, "light");
  await page.getByRole("button", { name: "Record a complaint" }).click();
  const panel = page.getByRole("dialog");
  await panel.getByLabel("From").fill("A. Writer");
  await panel.getByLabel("What it is about").fill("A song");
  await panel.getByRole("button", { name: "Save complaint" }).click();
  await expect(panel).toHaveCount(0);
  expect(saved).toEqual([expect.objectContaining({ claimant: "A. Writer", about: "A song", counterDay: "", closed: false })]);
});

test("the home page names the copyright contact when there is one", async ({ page }) => {
  await page.route("**/api/station-settings", (route) => json(route, 200, ON));
  await page.route(`${API}/public-info`, (route) => json(route, 200, { ok: true, contact: "legal@example.org" }));
  await openPage(page, "/", { width: 375 }, "light");
  await expect(page.getByText("legal@example.org")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Copyright" })).toBeVisible();
});
