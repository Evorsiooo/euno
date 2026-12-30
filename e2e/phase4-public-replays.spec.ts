import { expect, test, type Page } from "@playwright/test";
import { json } from "./liveHelpers";
import { silentWav } from "./silentWav";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** The public Replays pages. The server is answered by the test. */

const summary = { id: "r1", title: "Friday Night", hostName: "Sam", startedAtUtcMs: Date.UTC(2026, 11, 18, 20), durationMs: 90_000 };
const detail = (allowJumping: boolean) => ({
  ...summary,
  description: "Two hours of nothing in particular.",
  allowJumping,
  tracks: [
    { atMs: 0, durationMs: 40_000, title: "Opening song", artist: "Band", isJingle: false, url: "/audio.wav", coverUrl: "/cover.svg" },
    { atMs: 40_000, durationMs: 40_000, title: "Second song", artist: "Singer", isJingle: false, url: "/audio.wav" },
  ],
  voice: [],
});

const COVER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#2d6a4f"/><circle cx="5" cy="5" r="3" fill="#f4a261"/></svg>';

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

async function mock(page: Page, allowJumping = true) {
  await page.route("**/api/replays?**", (route) => json(route, 200, { ok: true, replays: [summary], next: null }));
  await page.route("**/api/replays", (route) => json(route, 200, { ok: true, replays: [summary], next: null }));
  await page.route("**/api/replays/show?**", (route) => json(route, 200, { ok: true, replay: detail(allowJumping) }));
  await page.route("**/audio.wav", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(40) }));
  await page.route("**/cover.svg", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: COVER }));
}

test("opens a show from the list, plays it in the Player bar, keeps it across pages and goes back to live", async ({ page }) => {
  await mock(page);
  await openPage(page, "/replays", { width: 1280, height: 800 }, "light");
  await page.getByRole("link", { name: "Friday Night" }).click();
  await expect(page).toHaveURL(/\/replays\?show=r1$/);
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  const bar = page.getByRole("region", { name: "Player" });
  await expect(bar).toContainText("Opening song · Replay");
  // Cover art on the song that has it, a note tile on the one that does not.
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "Opening song" }).locator("img")).toHaveAttribute("src", "/cover.svg");
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "Second song" }).locator("img")).toHaveCount(0);
  await expect(bar.locator("img")).toHaveAttribute("src", "/cover.svg");
  await page.getByRole("button", { name: "Play from Second song" }).click();
  await expect(bar).toContainText("Second song · Replay");
  await page.getByRole("button", { name: "All replays" }).click();
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
  page.on("console", (m) => console.log("PAGE", m.text()));
  await page.evaluate(() => {
    const where = () => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Back to live"); const r = b?.getBoundingClientRect(); return r ? `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}` : "gone"; };
    console.log("before click", where(), "scrollY", Math.round(scrollY), "inner", innerHeight);
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) addEventListener(type, (e) => const m = e as MouseEvent; const hit = document.elementFromPoint(m.clientX, m.clientY); console.log(type, "target", (e.target as Element).tagName, "fromPoint", hit?.tagName, hit?.closest("button")?.textContent, "pe", getComputedStyle(document.documentElement).pointerEvents, getComputedStyle(document.body).pointerEvents, "inert", document.querySelectorAll("[inert]").length, "vis", document.visibilityState, "fonts", document.fonts.status, "sheets", document.styleSheets.length, (e as MouseEvent).clientX, (e as MouseEvent).clientY, "button at", where(), performance.now().toFixed(0)), true);
    new MutationObserver(() => console.log("bar", document.querySelector('[aria-label="Player"]')?.textContent?.slice(0, 80), performance.now().toFixed(0))).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await bar.getByRole("button", { name: "Back to live" }).click();
  await expect(bar).not.toContainText("Replay");
});

test("a desk show plays and names what the DJ put on the decks", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await mock(page);
  const desk = {
    events: [
      { atMs: 0, type: "deck.load", payload: { deckId: "A", trackId: "d" } },
      { atMs: 0, type: "crossfader.set", payload: { position: -1, curve: "equal_power" } },
      { atMs: 0, type: "deck.play", payload: { deckId: "A", positionMs: 0 } },
    ],
    tracks: { d: { url: "/audio.wav", title: "Deck song", artist: "The DJ", durationMs: 40_000, gainDb: 0 } },
    holdMs: 8_000,
  };
  await page.route("**/api/replays/show?**", (route) => json(route, 200, { ok: true, replay: { ...detail(true), desk } }));
  await openPage(page, "/replays?show=r1", { width: 1280, height: 800 }, "light");
  await expect(page.getByRole("main")).toContainText("Deck song");
  await expect(page.getByRole("main")).not.toContainText("Opening song");
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  const bar = page.getByRole("region", { name: "Player" });
  await expect(bar).toContainText("Deck song · Replay");
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(bar.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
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

/** A station with one song on air now, so Home offers Listen. */
async function onAirStation(page: Page) {
  const item = { channelId: "default", itemId: "a", trackId: "a", mediaUrl: "/audio.wav", startUtcMs: Date.now() - 2_000, durationMs: 38_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false };
  await page.route("**/api/now-playing**", (route) => json(route, 200, { ok: true, nowPlaying: { mode: "auto_dj", voiceLive: false, track: { title: "On air song", artist: "Band" } } }));
  await page.route("**/api/timeline*", (route) => json(route, 200, { ok: true, serverTimeUtcMs: Date.now(), items: [item], tracks: {} }));
}

test("starting the station from the page takes the replay out, and the bar's show name keeps it playing", async ({ page }) => {
  await mock(page);
  await onAirStation(page);
  await openPage(page, "/replays?show=r1", { width: 1280, height: 800 }, "light");
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  const bar = page.getByRole("region", { name: "Player" });
  await page.getByRole("button", { name: "All replays" }).click();
  await bar.getByRole("link").click();
  await expect(page).toHaveURL(/\/replays\?show=r1$/);
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByRole("button", { name: "All replays" }).click();
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  // The stage's Play stands in for the bar, so the bar is looked at from further down the page.
  await page.locator("#replays").evaluate((part) => part.scrollIntoView());
  await expect(bar).not.toContainText("Replay");
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
});

test("pauses the replay on leaving the public pages, where nothing could stop it", async ({ page }) => {
  await mock(page);
  await openPage(page, "/replays?show=r1", { width: 1280, height: 800 }, "light");
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  const bar = page.getByRole("region", { name: "Player" });
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
  // Moved within the app, as a link would: the Admin frame has no Player bar.
  const go = (path: string) => page.evaluate((to) => { window.history.pushState(null, "", to); window.dispatchEvent(new PopStateEvent("popstate")); }, path);
  await go("/admin");
  await expect(bar).toHaveCount(0);
  await go("/replays?show=r1");
  await expect(bar.getByRole("button", { name: "Play" })).toBeVisible();
});

test("a replay started in a second tab pauses the one in the first, and the system controls name the show", async ({ page, context }) => {
  const second = await context.newPage();
  for (const tab of [page, second]) {
    await mock(tab);
    await openPage(tab, "/replays?show=r1", { width: 1280, height: 800 }, "light");
  }
  const bar = (tab: Page) => tab.getByRole("region", { name: "Player" });
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  await expect(bar(page).getByRole("button", { name: "Pause" })).toBeVisible();
  expect(await page.evaluate(() => navigator.mediaSession?.metadata?.title ?? null)).toBe("Friday Night");
  // The bar says Pause before the browser has given the first tab the station; pressing in the second any sooner
  // could let the first one ask last.
  await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held?.length ?? 0)).toBeGreaterThan(0);
  await second.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  await expect(bar(second).getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(bar(second).getByRole("button", { name: "Pause" })).toBeVisible();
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

test("Back from a replay returns to the list, not the top of the page", async ({ page }) => {
  await mock(page);
  await openPage(page, "/", { width: 375, height: 667 }, "light");
  await page.locator('a[href^="/replays?show="]').first().click();
  await expect(page.getByRole("button", { name: "All replays" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/replays$/);
  await expect(page.getByRole("heading", { level: 2, name: "Replays", exact: true })).toBeInViewport();
});
