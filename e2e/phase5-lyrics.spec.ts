import { expect, test, type Page, type Route } from "@playwright/test";
import type * as RuntimeNs from "../app/features/player/model/runtime";
import { fresh, open } from "./libraryMocks";
import { signedIn } from "./sessionMock";
import { openPage, THEMES, type Theme } from "./uiHelpers";

/** Phase 5: lyrics under Now playing and on a Library track. The station's reads are answered by the test. */

const RUNTIME_URL = "/app/features/player/model/runtime.ts";
const LINES = [
  { atMs: 0, text: "The kettle hums a little tune" },
  { atMs: 4_000, text: "the window fills with light" },
  { atMs: 30_000, text: "and nobody is in a hurry" },
  { atMs: 34_000, text: "Averyveryverylongwordwithoutanyspacesatalltoseewrappingg" },
  { atMs: 40_000, text: "slow morning, stay" },
];

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
/** Screenshots are written only when a folder is named. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS !== undefined) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

async function station(page: Page, lines = LINES): Promise<void> {
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, settings: { modules: { enabled: ["lyrics"] }, homepage: { blocks: [], links: [] } } }));
  await page.route("**/api/modules/lyrics/words**", (route) => json(route, { ok: true, lines }));
}

/** A sixty second track that started five seconds ago. */
async function playOne(page: Page): Promise<void> {
  await page.evaluate(async (url) => {
    const mod = (await import(/* @vite-ignore */ url)) as typeof RuntimeNs;
    const bytes = 8_000 * 2 * 60;
    const view = new DataView(new ArrayBuffer(44 + bytes));
    const put = (at: number, text: string): void => { for (let i = 0; i < text.length; i += 1) view.setUint8(at + i, text.charCodeAt(i)); };
    put(0, "RIFF"); view.setUint32(4, 36 + bytes, true); put(8, "WAVE"); put(12, "fmt ");
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 8_000, true); view.setUint32(28, 16_000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    put(36, "data"); view.setUint32(40, bytes, true);
    const items = [{ channelId: "default", itemId: "a", trackId: "a", mediaUrl: URL.createObjectURL(new Blob([view.buffer], { type: "audio/wav" })), startUtcMs: Date.now() - 5_000, durationMs: 55_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false }];
    mod.configurePlayer({
      sources: { fetchServerTime: () => Promise.resolve(Date.now()), fetchTimeline: () => Promise.resolve(items) },
      trackInfo: () => ({ title: "Slow Morning", artist: "The Quiet Hours", album: "Late Sessions", coverUrl: null }),
    });
  }, RUNTIME_URL);
}

async function nowPlaying(page: Page, width: number, theme: Theme) {
  await openPage(page, "/schedule", { width }, theme);
  await playOne(page);
  const bar = page.getByRole("region", { name: "Player" });
  await bar.getByRole("button", { name: "Play", exact: true }).click();
  await expect(bar).toContainText("Auto-DJ");
  await bar.getByRole("button", { name: "Open now playing" }).click();
  return page.getByRole("dialog", { name: "Now playing" });
}

for (const theme of THEMES) {
  for (const width of [375, 1280]) {
    test(`the words follow the song at ${width}px, ${theme}`, async ({ page }) => {
      await station(page);
      const dialog = await nowPlaying(page, width, theme);
      await expect(dialog.locator('li[aria-current="true"]')).toHaveText("the window fills with light");
      await dialog.getByRole("list", { name: "Words of this song" }).scrollIntoViewIfNeeded();
      expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
      await shot(page, `now-playing-${width}-${theme}`);
    });
  }
}

test("below full quality no words are shown or asked for", async ({ page }) => {
  await station(page);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/modules/lyrics/")) asked += 1;
  });
  await page.addInitScript(() => localStorage.setItem("euno.player.quality", "lite"));
  const dialog = await nowPlaying(page, 375, "light");
  await expect(dialog.getByRole("heading", { name: "Lyrics" })).toBeHidden();
  expect(asked).toBe(0);
});

test("a song with no words shows no lyrics heading", async ({ page }) => {
  await station(page, []);
  const dialog = await nowPlaying(page, 375, "light");
  await expect(dialog.getByRole("heading", { name: "Lyrics" })).toBeHidden();
});

for (const theme of THEMES) {
  for (const width of [375, 1280]) {
    test(`an admin adds and removes a track's words at ${width}px, ${theme}`, async ({ page }) => {
      await signedIn(page);
      await station(page);
      let entry: { source: string; lines: typeof LINES } = { source: "none", lines: [] };
      const sent: unknown[] = [];
      await page.route("**/api/modules/lyrics/track**", (route) => {
        const method = route.request().method();
        if (method !== "GET") sent.push(route.request().postDataJSON());
        if (method === "PUT") entry = { source: "file", lines: LINES };
        if (method === "POST") entry = { source: "off", lines: [] };
        return json(route, { ok: true, ...entry });
      });
      await open(page, fresh(), width, theme);
      await page.getByRole("button", { name: "Edit Morning" }).click();
      await expect(page.getByText("No lyrics yet.")).toBeVisible();
      await page.locator('input[accept^=".lrc"]').setInputFiles({ name: "morning.lrc", mimeType: "text/plain", buffer: Buffer.from("[00:01.00] hi") });
      await expect(page.getByText("From your file.")).toBeVisible();
      await page.getByRole("button", { name: "Remove lyrics" }).scrollIntoViewIfNeeded();
      await shot(page, `library-track-${width}-${theme}`);
      await page.getByRole("button", { name: "Remove lyrics" }).click();
      await expect(page.getByRole("button", { name: "Look them up again" })).toBeVisible();
      expect(sent).toMatchObject([{ text: "[00:01.00] hi" }, { lookAgain: false }]);
    });
  }
}
