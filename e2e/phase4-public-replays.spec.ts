import { expect, test, type Page } from "@playwright/test";
import { json } from "./liveHelpers";
import { silentWav } from "./silentWav";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

/** The public Replays pages. The server is answered by the test. */

const summary = { id: "r1", title: "Friday Night", hostName: "Sam", startedAtUtcMs: Date.UTC(2026, 11, 18, 20), durationMs: 90_000 };
const detail = (allowJumping: boolean) => ({
  ...summary,
  description: "Two hours of nothing in particular.",
  allowJumping,
  tracks: [
    { atMs: 0, durationMs: 40_000, title: "Opening song", artist: "Band", isJingle: false, url: "/audio.wav" },
    { atMs: 40_000, durationMs: 40_000, title: "Second song", artist: "Singer", isJingle: false, url: "/audio.wav" },
  ],
  voice: [],
});

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

async function mock(page: Page, allowJumping = true) {
  await page.route("**/api/replays?**", (route) => json(route, 200, { ok: true, replays: [summary], next: null }));
  await page.route("**/api/replays", (route) => json(route, 200, { ok: true, replays: [summary], next: null }));
  await page.route("**/api/replays/show?**", (route) => json(route, 200, { ok: true, replay: detail(allowJumping) }));
  await page.route("**/audio.wav", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(40) }));
}

test("opens a show from the list, plays it in the Player bar, keeps it across pages and goes back to live", async ({ page }) => {
  await mock(page);
  await openPage(page, "/replays", { width: 1280, height: 800 }, "light");
  await page.getByRole("link", { name: "Friday Night" }).click();
  await expect(page).toHaveURL(/\/replays\?show=r1$/);
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  const bar = page.getByRole("region", { name: "Player" });
  await expect(bar).toContainText("Opening song · Replay");
  await page.getByRole("button", { name: "Play from Second song" }).click();
  await expect(bar).toContainText("Second song · Replay");
  await page.getByRole("button", { name: "All replays" }).click();
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
  await bar.getByRole("button", { name: "Back to live" }).click();
  await expect(bar).not.toContainText("Replay");
});

test("says when jumping is off, and offers no jump", async ({ page }) => {
  await mock(page, false);
  await openPage(page, "/replays?show=r1", { width: 375, height: 700 }, "light");
  await expect(page.getByText("Jumping is off for this replay.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play from Second song" })).toBeDisabled();
  await expect(page.getByRole("slider", { name: "Position in the show" })).toHaveCount(0);
});

test("says when there are none, when a show is gone and when the read fails", async ({ page }) => {
  await page.route("**/api/replays", (route) => json(route, 200, { ok: true, replays: [], next: null }));
  await openPage(page, "/replays", { width: 768, height: 700 }, "dark");
  await expect(page.getByText("No replays yet.")).toBeVisible();
  await page.route("**/api/replays/show?**", (route) => json(route, 404, { ok: false }));
  await openPage(page, "/replays?show=gone", { width: 768, height: 700 }, "dark");
  await expect(page.getByText("This replay is not available")).toBeVisible();
  await page.route("**/api/replays", (route) => json(route, 503, { ok: false }));
  await openPage(page, "/replays", { width: 768, height: 700 }, "dark");
  await expect(page.getByText("Could not load replays", { exact: true })).toBeVisible();
});

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`the pages fit at ${width}px in ${theme}`, async ({ page }) => {
      await mock(page);
      for (const path of ["/replays", "/replays?show=r1"]) {
        await openPage(page, path, { width, height: 800 }, theme);
        await expect(page.getByText("Friday Night")).toBeVisible();
        await fits(page);
      }
      await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
      await expect(page.getByRole("button", { name: "Back to live" }).first()).toBeVisible();
      await fits(page);
      await page.screenshot({ path: `test-results/replays/${width}-${theme}.png`, fullPage: true });
    });
  }
}
