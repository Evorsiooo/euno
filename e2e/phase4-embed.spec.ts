import { expect, test, type Page } from "@playwright/test";
import { openPage, THEMES } from "./uiHelpers";

/** Phase 4 step 3: the embedded player at /embed. The station's two reads are answered by the test. */

type Answer = { status: number; body: unknown } | "never";

async function answers(page: Page, nowPlaying: Answer, settings: unknown = { ok: true, settings: { embed: { pollIntervalSeconds: 5, theme: "system" } } }): Promise<{ hits: () => number }> {
  let hits = 0;
  await page.route("**/api/station-settings", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(settings) }));
  await page.route("**/api/now-playing**", (route) => {
    hits += 1;
    if (nowPlaying === "never") return undefined;
    return route.fulfill({ status: nowPlaying.status, contentType: "application/json", body: JSON.stringify(nowPlaying.body) });
  });
  return { hits: () => hits };
}

const live = { status: 200, body: { ok: true, nowPlaying: { mode: "live", voiceLive: true, track: { title: "Late Sessions Live", artist: "The Quiet Hours" } } } };
const autoDj = { status: 200, body: { ok: true, nowPlaying: { mode: "auto_dj", voiceLive: false, track: { title: "Slow Morning", artist: "The Quiet Hours" } } } };
const offline = { status: 200, body: { ok: true, nowPlaying: { mode: "offline", voiceLive: false, track: null } } };

test("shows the track and the mode, with an Open station link", async ({ page }) => {
  await answers(page, autoDj);
  await openPage(page, "/embed", { width: 375 }, "light");
  const player = page.getByRole("region", { name: "Radio player" });
  await expect(player).toContainText("Slow Morning");
  await expect(player).toContainText("Auto-DJ");
  await expect(player.getByRole("link", { name: "Open station" })).toHaveAttribute("target", "_blank");
});

test("live shows the On air badge in words", async ({ page }) => {
  await answers(page, live);
  await openPage(page, "/embed", { width: 375 }, "dark");
  await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Live");
});

test("offline says the station is not on air yet", async ({ page }) => {
  await answers(page, offline);
  await openPage(page, "/embed", { width: 375 }, "light");
  await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Not on air yet");
});

test("a failing server shows a generic message and Try again recovers", async ({ page }) => {
  let ok = false;
  await page.route("**/api/station-settings", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/api/now-playing**", (route) =>
    ok ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(autoDj.body) }) : route.fulfill({ status: 500, body: "internal stack trace" }),
  );
  await openPage(page, "/embed", { width: 320 }, "light");
  const player = page.getByRole("region", { name: "Radio player" });
  await expect(player).toContainText("Could not load the player.");
  await expect(player).not.toContainText(/stack|500|internal/i);
  ok = true;
  await player.getByRole("button", { name: "Try again" }).click();
  await expect(player).toContainText("Slow Morning");
});

test("a hidden frame stops asking, and asks again when it shows", async ({ page }) => {
  const seen = await answers(page, autoDj);
  await openPage(page, "/embed", { width: 375 }, "light");
  await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Slow Morning");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const before = seen.hits();
  await page.waitForTimeout(6_500);
  expect(seen.hits()).toBe(before);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => seen.hits()).toBeGreaterThan(before);
});

for (const theme of THEMES) {
  for (const width of [320, 375, 1280] as const) {
    test(`fits without sideways scrolling at ${width}px, ${theme}, even with long text`, async ({ page }) => {
      await answers(page, { status: 200, body: { ok: true, nowPlaying: { mode: "live", voiceLive: true, track: { title: "Averyveryverylongfilenamewithoutanyspacesatalltoseewrappingg", artist: "Anotherveryverylongartistnamewithoutanyspacesatall" } } } });
      await openPage(page, "/embed", { width }, theme);
      await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Averyvery");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const link = await page.getByRole("link", { name: "Open station" }).boundingBox();
      expect(link?.height ?? 0).toBeGreaterThanOrEqual(44);
    });
  }
}
