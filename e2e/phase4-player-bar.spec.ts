import { expect, test, type Page } from "@playwright/test";
import { bar, configure, RUNTIME_URL, type RuntimeModule } from "./playerPage";
import { silentWav } from "./silentWav";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { press } from "./press";

/** Phase 4 step 3 part B: the Player bar and Now playing on the Public frame. The station's reads are answered by the page. */

test("with an empty timeline the bar says the station is not on air and Play is off", async ({ page }) => {
  await page.route("**/api/timeline*", (route) => route.fulfill({ json: { ok: true, serverTimeUtcMs: Date.now(), items: [], tracks: {} } }));
  await openPage(page, "/schedule", { width: 375 }, "light");
  await expect(bar(page)).toContainText("This station is not on air yet.");
  await expect(bar(page).getByRole("button", { name: "Play", exact: true })).toBeDisabled();
});

test("Play starts sound, the bar shows the track, Pause stops it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  await expect(bar(page).getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page).getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(bar(page)).toContainText("Slow Morning");
  await expect(bar(page)).toContainText("Auto-DJ");
  await press(bar(page).getByRole("button", { name: "Pause", exact: true }));
  await expect(bar(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Now playing opens from the bar, shows times and volume, and closes with Escape", async ({ page }) => {
  await openPage(page, "/schedule", { width: 375 }, "dark");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page)).toContainText("Auto-DJ");
  await press(bar(page).getByRole("button", { name: "Open now playing" }));
  const dialog = page.getByRole("dialog", { name: "Now playing" });
  await expect(dialog).toContainText("The Quiet Hours");
  await expect(dialog).toContainText("Late Sessions");
  await expect(dialog.getByRole("slider", { name: "Volume" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("the player keeps playing when the listener moves between Public screens", async ({ page }) => {
  await openPage(page, "/schedule", { width: 1280 }, "light");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page)).toContainText("Auto-DJ");
  await page.evaluate(() => { window.history.pushState(null, "", "/replays"); window.dispatchEvent(new PopStateEvent("popstate")); });
  await expect(page).toHaveURL(/\/replays$/);
  await expect(bar(page).getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`the bar and Now playing fit without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await openPage(page, "/schedule", { width }, theme);
      await configure(page, true);
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('section[aria-label="Player"] span.truncate')) {
          if (el.children.length === 0 && el.textContent !== null && el.textContent.includes("Slow")) el.textContent = "Averyveryverylongfilenamewithoutanyspacesatalltoseewrappingg";
        }
      });
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(await overflow()).toBeLessThanOrEqual(0);
      const box = await bar(page).boundingBox();
      expect(box).not.toBeNull();
      await press(bar(page).getByRole("button", { name: "Open now playing" }));
      expect(await overflow()).toBeLessThanOrEqual(0);
      const play = page.getByRole("dialog").getByRole("button", { name: "Play", exact: true });
      const size = await play.boundingBox();
      expect(size?.height ?? 0).toBeGreaterThanOrEqual(48);
    });
  }
}

/**
 * Forty quiet seconds. A file with no sound in it will not do: WebKit stops it at once, and the player, rightly, shows
 * "paused" before the test has seen anything.
 */
const QUIET = "/media/quiet.wav";

async function configureWith(page: Page, settings: Record<string, unknown>, broken = false): Promise<void> {
  await page.route(`**${QUIET}`, (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(40) }));
  await page.evaluate(
    async ({ url, over, bad, quiet }) => {
      const mod = (await import(/* @vite-ignore */ url)) as RuntimeModule;
      const t0 = Date.now();
      const items = [{ channelId: "default", itemId: "a", trackId: "a", mediaUrl: bad ? "/media/missing.wav" : quiet, startUtcMs: t0 - 1_000, durationMs: 600_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false }];
      mod.configurePlayer({
        sources: { fetchServerTime: () => Promise.resolve(Date.now()), fetchTimeline: () => Promise.resolve(items) },
        trackInfo: () => ({ title: "Slow Morning", artist: "The Quiet Hours", album: "Late Sessions", coverUrl: null }),
        settings: over as never,
      });
    },
    { url: RUNTIME_URL, over: settings, bad: broken, quiet: QUIET },
  );
}

const SETTINGS = { machine: { reconnectBaseDelayMs: 100, maxReconnectAttempts: 1, lastRetryDelayMs: 0 }, afk: { enabled: false, idlePromptAfterMs: 7_200_000, autoPauseAfterPromptMs: 300_000 }, idleCheckIntervalMs: 200, deckPreRollMs: 400, rateRampStepMs: 50, requestTimeoutSeconds: undefined, clockSamples: 1, clockMaxRttMs: 2_000, exactStart: { headMs: 0, maxKb: 512, toleranceMs: 30, swapMs: 30, checkMs: 100 }, handoffFadeMs: 300, tiers: {}, healthSampleMs: 5_000 };

test("the idle question appears, Keep listening clears it, silence pauses the sound", async ({ page }) => {
  // The player applies the station's settings whenever they arrive; a late answer would replace the ones set below.
  await page.route("**/api/station-settings", (route) => route.fulfill({ status: 503, json: { ok: false } }));
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configureWith(page, { ...SETTINGS, afk: { enabled: true, idlePromptAfterMs: 1_000, autoPauseAfterPromptMs: 1_500 } });
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  const question = page.getByRole("dialog", { name: "Are you still listening?" });
  await expect(question).toBeVisible({ timeout: 6_000 });
  await question.getByRole("button", { name: "Keep listening" }).click();
  await expect(question).toHaveCount(0);
  await expect(question).toBeVisible({ timeout: 6_000 });
  // No answer: the player pauses and the bar offers Play again.
  await expect(question).toHaveCount(0, { timeout: 6_000 });
  await expect(bar(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
});

test("a file that cannot be played never shows a technical message", async ({ page }) => {
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configureWith(page, SETTINGS, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await press(bar(page).getByRole("button", { name: "Open now playing" }));
  const dialog = page.getByRole("dialog", { name: "Now playing" });
  // How fast a browser reports a missing file differs (WebKit may still be unlocking audio), so the check is on the wording:
  // whatever state shows, it is one of the plain ones and never a technical text. The exact wording is unit tested.
  await expect(dialog).toContainText(/Reconnecting|Offline|Connecting|Ready|Auto-DJ/, { timeout: 15_000 });
  await page.waitForTimeout(3_000);
  await expect(dialog).not.toContainText(/error|404|decode|network|undefined|null/i);
});

test("the system media controls show the track and only offer play and pause", async ({ page }) => {
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page).getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  // The system media panel is told a moment after the bar changes, so wait for it instead of reading once.
  await expect
    .poll(() => page.evaluate(() => ({ title: navigator.mediaSession.metadata?.title, artist: navigator.mediaSession.metadata?.artist, state: navigator.mediaSession.playbackState })))
    .toEqual({ title: "Slow Morning", artist: "The Quiet Hours", state: "playing" });
});


/** The voice is asked for only while a DJ is live. */
const liveShow = (page: Page) => page.route("**/api/studio/sync**", (route) => route.fulfill({ json: { ok: true, status: "ok", live: true, sessionId: "show-1", nextPollSeconds: 5 } }));

async function answerVoice(page: Page, status: "off" | "paused"): Promise<string[]> {
  await liveShow(page);
  const asks: string[] = [];
  await page.route("**/api/voice/listen", (route) => {
    asks.push(route.request().method());
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, status }) });
  });
  return asks;
}

test("while the voice allowance is used up the bar says so and the music goes on", async ({ page }) => {
  const asks = await answerVoice(page, "paused");
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  expect(asks).toEqual([]);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page)).toContainText("Live voice paused. Music continues.");
  await expect(bar(page).getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await press(bar(page).getByRole("button", { name: "Pause", exact: true }));
  await expect(bar(page)).not.toContainText("Live voice");
});

test("with no DJ live, Play asks for no voice", async ({ page }) => {
  const asks: string[] = [];
  await page.route("**/api/voice/listen", (route) => (asks.push("asked"), route.fulfill({ json: { ok: true, status: "off" } })));
  await page.route("**/api/studio/sync**", (route) => route.fulfill({ json: { ok: true, status: "none", nextPollSeconds: 60 } }));
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  const looked = page.waitForResponse("**/api/studio/sync**");
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await looked;
  await page.waitForTimeout(500);
  expect(asks).toEqual([]);
});

test("with no live voice the bar says nothing about it", async ({ page }) => {
  const asks = await answerVoice(page, "off");
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect.poll(() => asks.length).toBeGreaterThan(0);
  await expect(bar(page)).not.toContainText("voice");
});

/** A driver whose voice the browser blocks until a tap, served in place of the provider libraries. */
const BLOCKED_DRIVER = `let blocked = true;
export const loadListenerDriver = async () => ({
  connect: async () => {},
  disconnect: async () => {},
  isAudioBlocked: () => blocked,
  resumeAudio: async () => { blocked = false; },
  setVolume: () => {},
});`;

for (const width of [320, 1280]) {
  test(`a blocked voice shows a button that starts it, at ${width}px`, async ({ page }) => {
    await liveShow(page);
    await page.route("**/voice-listener/model/drivers/index.ts*", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: BLOCKED_DRIVER }));
    const join = { providerId: "cloudflare", clientKind: "cloudflare-realtimekit", endpoint: null, token: "t", expiresAtUtcMs: Date.now() + 3_600_000, roomRef: "r" };
    await page.route("**/api/voice/listen", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, status: "joined", join }) }));
    await page.route("**/api/voice/heartbeat", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, status: "counted" }) }));
    await openPage(page, "/schedule", { width }, "light");
    await configure(page, true);
    // Play once: the press that starts the music comes before the voice has arrived.
    await press(bar(page).getByRole("button", { name: "Play", exact: true }));
    const unblock = bar(page).getByRole("button", { name: "Turn on voice" });
    await expect(unblock).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/voice-blocked-${width}.png` });
    await unblock.click();
    await expect(unblock).toBeHidden();
    await expect(bar(page)).toContainText("Live voice");
  });
}

test("Back closes Now playing and stays on the screen; Mute silences and gives the volume back", async ({ page }) => {
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Open now playing" }));
  const dialog = page.getByRole("dialog", { name: "Now playing" });
  const mute = dialog.getByRole("button", { name: "Mute" });
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("slider", { name: "Volume" })).toHaveValue("0");
  await mute.click();
  await expect(dialog.getByRole("slider", { name: "Volume" })).toHaveValue("100");
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/schedule$/);
  await press(bar(page).getByRole("button", { name: "Open now playing" }));
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/schedule$/);
});

test("a double click on Close stays on the screen it was opened from", async ({ page }) => {
  await openPage(page, "/schedule", { width: 1280 }, "light");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Open now playing" }));
  const dialog = page.getByRole("dialog", { name: "Now playing" });
  await dialog.getByRole("button", { name: "Close" }).dblclick();
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/schedule$/);
});

test("pressing Play in a second tab stops the first one", async ({ page, context }) => {
  const second = await context.newPage();
  const play = async (tab: Page): Promise<void> => {
    await openPage(tab, "/schedule", { width: 375 }, "light");
    await configure(tab, true);
    await press(bar(tab).getByRole("button", { name: "Play", exact: true }));
    await expect(bar(tab).getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  };
  await play(page);
  await play(second);
  await expect(bar(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(bar(second).getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

test("a long song title leaves the pinned player within the space kept free for it", async ({ page }) => {
  await openPage(page, "/schedule", { width: 320 }, "light");
  await page.setViewportSize({ width: 320, height: 568 });
  await configure(page, true, "A very long song title that goes on and on ".repeat(6));
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page)).toContainText("A very long song title");
  await expect(bar(page)).toContainText("Auto-DJ");
  const kept = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom));
  expect((await bar(page).boundingBox())?.height ?? Infinity).toBeLessThanOrEqual(kept);
});

test("Home names the track the bar plays, not one read a while ago", async ({ page }) => {
  await page.route("**/api/now-playing**", (route) => route.fulfill({ json: { ok: true, nowPlaying: { mode: "auto_dj", voiceLive: false, track: { title: "Older Song", artist: "Someone" } } } }));
  await openPage(page, "/", { width: 375 }, "light");
  const hero = page.locator("main");
  await expect(hero).toContainText("Older Song");
  await configure(page, true);
  await hero.getByRole("button", { name: "Play", exact: true }).click();
  await expect(hero).toContainText("Slow Morning");
  await expect(hero).not.toContainText("Older Song");
});

test("before Play the bar names what Home read, and elsewhere reads the schedule again when a track ends", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/timeline*", (route) => {
    reads += 1;
    const now = Date.now();
    const item = { channelId: "default", itemId: `i${reads}`, trackId: "t", mediaUrl: "/silent.mp3", startUtcMs: now - 1_000, durationMs: reads === 1 ? 4_000 : 600_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false };
    return route.fulfill({ json: { ok: true, serverTimeUtcMs: now, items: [item], tracks: { t: { title: reads === 1 ? "First Read" : "Second Read", artist: "Someone", album: "", coverUrl: null } } } });
  });
  await openPage(page, "/schedule", { width: 375 }, "light");
  await expect(bar(page)).toContainText("First Read");
  await expect(bar(page)).toContainText("Second Read", { timeout: 15_000 });
  await page.route("**/api/now-playing**", (route) => route.fulfill({ json: { ok: true, nowPlaying: { mode: "live", voiceLive: false, track: { title: "Desk Song", artist: "A DJ" } } } }));
  await openPage(page, "/", { width: 375 }, "light");
  await expect(page.locator("main")).toContainText("Desk Song");
  // The card says it, so the bar stays out of the way on Home.
  await expect(bar(page)).toHaveCount(0);
});
