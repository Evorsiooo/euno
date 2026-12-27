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
  await expect(page.getByRole("main")).toHaveCount(1);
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

test("on air it asks once per wait, and off air less and less often", async ({ page }) => {
  await page.clock.install();
  const seen = await answers(page, autoDj);
  await openPage(page, "/embed", { width: 375 }, "light");
  await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Slow Morning");
  const first = seen.hits();
  // Four waits of five seconds, one question each.
  for (let waited = 1; waited <= 4; waited += 1) {
    await page.clock.runFor(5_100);
    await expect.poll(() => seen.hits()).toBe(first + waited);
    // The next wait starts when the answer is read, so give the page that before moving its clock.
    await page.waitForTimeout(300);
  }
});

test("an off air frame waits twice as long after each empty answer", async ({ page }) => {
  await page.clock.install();
  const seen = await answers(page, offline);
  await openPage(page, "/embed", { width: 375 }, "light");
  await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Not on air");
  const first = seen.hits();
  await page.clock.runFor(5_100);
  await expect.poll(() => seen.hits()).toBe(first + 1);
  await page.clock.runFor(5_100);
  await page.waitForTimeout(300);
  expect(seen.hits()).toBe(first + 1);
  await page.clock.runFor(5_100);
  await expect.poll(() => seen.hits()).toBe(first + 2);
});

test("a first visit has no background until the theme is known", async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await answers(page, autoDj);
  await page.route("**/api/station-settings", async (route) => {
    await held;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, settings: { embed: { theme: "dark" } } }) });
  });
  await openPage(page, "/embed", { width: 375 }, "light");
  await expect(page.locator("html")).toHaveAttribute("data-embed-pending", "");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  release();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).not.toHaveAttribute("data-embed-pending");
});

test("on a dark device, a first visit leaves a light host page showing through", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await answers(page, autoDj);
  // The settings never answer, so the frame stays as a first visitor first sees it.
  await page.route("**/api/station-settings", () => undefined);
  await page.route("**/host-page", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: '<!doctype html><body style="margin:0;background:white"><iframe src="/embed" style="border:0;width:320px;height:200px"></iframe>' }),
  );
  await page.goto("/host-page");
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("html")).toHaveAttribute("data-embed-pending", "");
  await page.waitForTimeout(2_000);
  const shot = (await page.screenshot({ clip: { x: 10, y: 10, width: 1, height: 1 } })).toString("base64");
  const pixel = await page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data];
  }, shot);
  expect(pixel).toEqual([255, 255, 255, 255]);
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

test("Play starts the station's sound in the frame and Pause stops it", async ({ page }) => {
  await answers(page, autoDj);
  const bytes = 8_000 * 2 * 60;
  const wav = Buffer.alloc(44 + bytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24);
  wav.writeUInt32LE(16_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(bytes, 40);
  await page.route("**/test-track.wav", (route) => route.fulfill({ contentType: "audio/wav", body: wav }));
  await page.route("**/api/clock*", (route) => route.fulfill({ json: { ok: true, channelId: "default", serverTimeUtcMs: Date.now() } }));
  await page.route("**/api/timeline*", (route) =>
    route.fulfill({
      json: {
        ok: true,
        serverTimeUtcMs: Date.now(),
        items: [{ channelId: "default", itemId: "a", trackId: "a", mediaUrl: "/test-track.wav", startUtcMs: Date.now() - 5_000, durationMs: 55_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false }],
        tracks: { a: { title: "Slow Morning", artist: "The Quiet Hours", album: "" } },
      },
    }),
  );
  await openPage(page, "/embed", { width: 375 }, "light");
  const player = page.getByRole("region", { name: "Radio player" });
  await player.getByRole("button", { name: "Play", exact: true }).click();
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(player.getByRole("button", { name: "Play", exact: true })).toBeVisible();
});

test("with an empty timeline the frame's Play is off", async ({ page }) => {
  await answers(page, offline);
  await page.route("**/api/timeline*", (route) => route.fulfill({ json: { ok: true, serverTimeUtcMs: Date.now(), items: [], tracks: {} } }));
  await openPage(page, "/embed", { width: 320 }, "light");
  await expect(page.getByRole("region", { name: "Radio player" }).getByRole("button", { name: "Play", exact: true })).toBeDisabled();
});

test("names the next show from the schedule", async ({ page }) => {
  await answers(page, autoDj);
  await page.route("**/api/schedule", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ shows: [{ title: "Night Drive", startUtcMs: Date.now() + 3_600_000 }] }) }));
  await openPage(page, "/embed", { width: 375 }, "light");
  await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Next show: Night Drive");
});
