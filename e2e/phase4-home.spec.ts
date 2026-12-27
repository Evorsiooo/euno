import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 4 step 3: the public Home. Its reads are answered by the test. */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

type Station = { readonly offAir?: boolean; readonly live?: boolean; readonly historyFails?: boolean; readonly blocks?: readonly { id: string; enabled: boolean }[] };

async function stub(page: Page, station: Station = {}): Promise<void> {
  const blocks = station.blocks ?? ["live", "nowPlaying", "upNext", "recent", "links"].map((id) => ({ id, enabled: true }));
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, settings: { homepage: { blocks, links: [{ label: "Our shop", url: "https://example.com/shop" }] } } }));
  await page.route("**/api/studio/sync**", (route) => json(route, station.live === true ? { ok: true, status: "ok", live: true, nextPollSeconds: 5 } : { ok: true, status: "none", nextPollSeconds: 60 }));
  await page.route("**/api/now-playing**", (route) =>
    json(route, { ok: true, nowPlaying: station.offAir === true ? { mode: "offline", track: null, voiceLive: false } : { mode: "auto_dj", voiceLive: false, track: { title: "Slow Morning", artist: "The Quiet Hours" } } }),
  );
  await page.route("**/api/schedule", (route) =>
    json(route, { ok: true, shows: station.offAir === true ? [] : [{ showId: "s", title: "Night Drive", hosts: ["sam"], startUtcMs: Date.now() + 3_600_000 }] }),
  );
  await page.route("**/api/history/recent", (route) =>
    station.historyFails === true ? json(route, {}, 500) : json(route, { ok: true, entries: station.offAir === true ? [] : [{ startedAtUtcMs: Date.now() - 200_000, title: "Early Light", artist: "Field Notes" }] }),
  );
}

const main = (page: Page) => page.locator("main");

test("shows what is on, what is next, what was played and the station's links", async ({ page }) => {
  await stub(page);
  await openPage(page, "/", { width: 1280 }, "light");
  await expect(main(page)).toContainText("Slow Morning");
  await expect(main(page)).toContainText("Night Drive");
  await expect(main(page)).toContainText("With sam");
  await expect(main(page)).toContainText("Early Light");
  await expect(page.getByRole("link", { name: "Our shop" })).toHaveAttribute("rel", "noopener noreferrer");
  await expect(main(page)).not.toContainText("A DJ is live now.");
});

test("the live banner shows only while a DJ is live", async ({ page }) => {
  await stub(page, { live: true });
  await openPage(page, "/", { width: 375 }, "dark");
  await expect(main(page)).toContainText("A DJ is live now.");
});

test("a first run says nothing has played and hides the empty blocks", async ({ page }) => {
  await stub(page, { offAir: true });
  await openPage(page, "/", { width: 375 }, "light");
  await expect(main(page)).toContainText("Nothing has played yet.");
  await expect(main(page)).not.toContainText("Up next");
  await expect(main(page)).not.toContainText("Recently played");
});

test("one block that fails does not hide the others, and a switched off block is not read", async ({ page }) => {
  await stub(page, { historyFails: true, blocks: [{ id: "recent", enabled: true }, { id: "nowPlaying", enabled: true }, { id: "links", enabled: false }] });
  await openPage(page, "/", { width: 375 }, "light");
  await expect(main(page)).toContainText("Could not load this.");
  await expect(main(page)).toContainText("Slow Morning");
  await expect(page.getByRole("link", { name: "Our shop" })).toHaveCount(0);
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`fits without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await stub(page, { live: true });
      await openPage(page, "/", { width }, theme);
      await expect(main(page)).toContainText("Early Light");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test("Up next is read again when the listener comes back to the page", async ({ page }) => {
  await stub(page);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/schedule")) asked += 1;
  });
  await openPage(page, "/", { width: 375 }, "light");
  await expect(main(page)).toContainText("Night Drive");
  const before = asked;
  const show = (state: string): Promise<void> =>
    page.evaluate((next) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => next });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await show("hidden");
  await show("visible");
  await expect.poll(() => asked).toBeGreaterThan(before);
});

for (const width of [375, 1280]) {
  test(`the blocks stay in one centred column and Play is on screen once, at ${width}px`, async ({ page }) => {
    await stub(page);
    await openPage(page, "/", { width }, "light");
    await page.setViewportSize({ width, height: 700 });
    await expect(main(page)).toContainText("Early Light");
    // The stage spans the column; the other blocks sit inside it, side by side where there is room.
    const uneven = await main(page).evaluate((node) => {
      const room = node.getBoundingClientRect();
      const [stage, ...rest] = [...node.querySelectorAll("section")].map((block) => block.getBoundingClientRect());
      const centred = Math.abs(stage!.left - room.left - (room.right - stage!.right)) <= 2;
      return rest.filter((block) => block.left < stage!.left - 1 || block.right > stage!.right + 1).length + (centred ? 0 : 1);
    });
    expect(uneven).toBe(0);
    await expect(page.getByRole("button", { name: "Play", exact: true })).toHaveCount(1);
    await expect(main(page).getByRole("button", { name: "Play", exact: true })).toBeInViewport({ ratio: 1 });
  });
}

test("the Player bar takes over once the Now playing card has scrolled away", async ({ page }) => {
  await stub(page);
  await openPage(page, "/", { width: 375 }, "light");
  await page.setViewportSize({ width: 375, height: 420 });
  const bar = page.getByRole("region", { name: "Player" });
  await expect(main(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(bar).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toBeInViewport({ ratio: 1 });
});

test("the track on Home's card opens Now playing", async ({ page }) => {
  await stub(page);
  await openPage(page, "/", { width: 375 }, "light");
  await main(page).getByRole("button", { name: "Open now playing" }).click();
  await expect(page.getByRole("dialog", { name: "Now playing" })).toBeVisible();
});

test("Full schedule opens the schedule without reloading the page", async ({ page }) => {
  await stub(page);
  await openPage(page, "/", { width: 375 }, "light");
  await page.evaluate(() => document.body.setAttribute("data-kept", "yes"));
  await page.getByRole("link", { name: "Full schedule" }).click();
  await expect(page).toHaveURL(/\/schedule$/);
  await expect(page.locator("body")).toHaveAttribute("data-kept", "yes");
});

for (const width of WIDTHS) {
  test(`one page with no menu bar: the player is centred and the rest is below, at ${width}px`, async ({ page }) => {
    await stub(page);
    await openPage(page, "/", { width }, "light");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    const play = main(page).getByRole("button", { name: "Play", exact: true });
    const box = await play.boundingBox();
    expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - width / 2)).toBeLessThanOrEqual(10);
    for (const part of ["Schedule", "Replays"]) await expect(main(page).getByRole("heading", { level: 2, name: part, exact: true })).toBeAttached();
  });
}

test("the schedule and replays addresses open the same page at that part", async ({ page }) => {
  await stub(page);
  for (const [path, part] of [["/schedule", "Schedule"], ["/replays", "Replays"]] as const) {
    await openPage(page, path, { width: 375 }, "light");
    await expect(main(page).getByRole("heading", { level: 2, name: part, exact: true })).toBeInViewport();
    await expect(main(page).getByRole("region", { name: "Now playing" })).not.toBeInViewport();
  }
});

test("with Now playing switched off the page still starts with who the station is", async ({ page }) => {
  await stub(page, { blocks: [{ id: "links", enabled: true }, { id: "nowPlaying", enabled: false }] });
  await openPage(page, "/", { width: 320 }, "light");
  const name = main(page).locator("p.uppercase").first();
  await expect(name).toBeInViewport();
  const corner = await page.getByRole("button", { name: "Open menu" }).boundingBox();
  const link = await page.getByRole("link", { name: "Our shop" }).boundingBox();
  expect((link?.y ?? 0)).toBeGreaterThan((corner?.y ?? 0) + (corner?.height ?? 0));
});
