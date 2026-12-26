import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

/** Phase 5: switching a module on shows it, and the likes and requests screens. Reads are answered by the test. */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const SONGS = [
  { id: "a", title: "Slow Morning", artist: "The Quiet Hours" },
  { id: "b", title: "Averyveryverylongfilenamewithoutanyspacesatalltoseewrappingg", artist: "Field Notes" },
];

/** A station whose switched-on modules change when the admin saves, as the real one does. */
async function stub(page: Page, on: string[] = []): Promise<{ enabled: string[]; asked: unknown[] }> {
  const station = { enabled: on, asked: [] as unknown[] };
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, settings: { modules: { enabled: station.enabled }, homepage: { blocks: [], links: [] } } }));
  await page.route("**/api/admin/settings/modules", (route) => {
    if (route.request().method() === "PUT") station.enabled = (route.request().postDataJSON() as { enabled: string[] }).enabled;
    return json(route, { ok: true, settings: { enabled: station.enabled } });
  });
  await page.route("**/api/modules/requests/open", (route) => json(route, { ok: true, open: true }));
  await page.route("**/api/modules/requests/songs**", (route) => json(route, { ok: true, songs: SONGS, more: false }));
  await page.route("**/api/modules/requests/request", (route) => {
    station.asked.push(route.request().postDataJSON());
    return station.asked.length === 1 ? json(route, { ok: true, queued: true }) : json(route, { ok: false, retryAfterSeconds: 600 }, 429);
  });
  await page.route("**/api/modules/requests/waiting**", (route) => json(route, { ok: true, live: false, checkSeconds: 30, items: [{ id: "r1", trackId: "a", ...SONGS[0], atUtcMs: 1 }] }));
  return station;
}

const askButton = (page: Page) => page.getByRole("button", { name: "Request a song" });

test("Modules lists what the app ships with, switched off", async ({ page }) => {
  await page.route("**/api/admin/settings/modules", (route) => route.fulfill({ json: { ok: true, settings: { enabled: [] } } }));
  await signedIn(page);
  await openPage(page, "/admin/settings/modules", { width: 375 }, "light");
  for (const name of ["Listener figures", "Reports", "Chat", "Call-ins"]) await expect(page.getByRole("switch", { name, exact: true })).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("the open playlists save only when changed, and unsaved ticks are asked about", async ({ page }) => {
  await signedIn(page);
  await stub(page, ["requests"]);
  await page.route("**/api/modules/requests/playlists", (route) => route.fulfill({ json: { ok: true, playlists: [{ id: "p1", name: "Morning mix", open: false }] } }));
  await openPage(page, "/admin/settings/modules", { width: 1280 }, "light");
  await page.getByText("Song requests settings").click();
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(page.getByRole("checkbox", { name: "Morning mix" })).toBeVisible();
  await expect(save).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Morning mix" }).click();
  await expect(save).toBeEnabled();
  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeVisible();
});

test("two changed forms share one bar, and its button saves both", async ({ page }) => {
  await signedIn(page);
  const station = await stub(page, ["requests"]);
  const sent: unknown[] = [];
  await page.route("**/api/modules/requests/playlists", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { ok: true, playlists: [{ id: "p1", name: "Morning mix", open: false }] } });
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await openPage(page, "/admin/settings/modules", { width: 1280 }, "light");
  await page.getByText("Song requests settings").click();
  await page.getByRole("checkbox", { name: "Morning mix" }).click();
  await page.getByRole("switch", { name: "Song requests" }).click();
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(save).toHaveCount(1);
  await save.click();
  await expect.poll(() => sent.length).toBe(1);
  await expect.poll(() => station.enabled).toEqual([]);
  await expect(save).toHaveCount(0);
});

test("the module switches go back to the shipped state, all off", async ({ page }) => {
  await signedIn(page);
  await stub(page, ["requests"]);
  await openPage(page, "/admin/settings/modules", { width: 1280 }, "light");
  await page.getByRole("button", { name: "Reset modules to defaults" }).click();
  await expect(page.getByRole("switch", { name: "Song requests" })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
});

test("a module that is switched on appears, and one that is off shows nothing", async ({ page }) => {
  await signedIn(page);
  const station = await stub(page);
  await openPage(page, "/", { width: 1280 }, "light");
  await expect(askButton(page)).toHaveCount(0);
  await openPage(page, "/admin/settings/modules", { width: 1280 }, "light");
  await page.getByRole("switch", { name: "Song requests" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(station.enabled).toEqual(["requests"]);
  await openPage(page, "/", { width: 1280 }, "light");
  await expect(askButton(page)).toBeVisible();
});

test("a listener asks for a song, and is told when to try again after a refusal", async ({ page }) => {
  const station = await stub(page, ["requests"]);
  await openPage(page, "/", { width: 375 }, "light");
  await askButton(page).click();
  const panel = page.getByRole("dialog", { name: "Request a song" });
  await panel.getByRole("button", { name: "Request Slow Morning" }).click();
  await expect(panel.getByText("Your request will play soon.")).toBeVisible();
  await panel.getByRole("button", { name: "Request Slow Morning" }).click();
  await expect(panel.getByText("Try again in 10 minutes.")).toBeVisible();
  expect(station.asked).toEqual([{ trackId: "a" }, { trackId: "a" }]);
});

test("a DJ sees what is waiting", async ({ page }) => {
  await signedIn(page, "dj");
  await stub(page, ["requests"]);
  await openPage(page, "/studio", { width: 1280 }, "light");
  await expect(page.getByRole("button", { name: "Add to queue: Slow Morning" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Slow Morning" })).toBeVisible();
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`the request list fits without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await stub(page, ["requests"]);
      await openPage(page, "/", { width }, theme);
      await askButton(page).click();
      await expect(page.getByRole("button", { name: "Request Slow Morning" })).toBeVisible();
      const panel = page.getByRole("dialog", { name: "Request a song" });
      expect(await panel.evaluate((node) => Math.max(0, ...[...node.querySelectorAll("*")].map((child) => child.getBoundingClientRect().right - node.getBoundingClientRect().right)))).toBeLessThanOrEqual(0.5);
    });
  }
}
