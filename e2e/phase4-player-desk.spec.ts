import { expect, test, type Page } from "@playwright/test";
import type * as RuntimeNs from "../app/features/player/model/runtime";
import { openPage } from "./uiHelpers";
import { press } from "./press";

/** The listener's side of the DJ Desk: a track on a deck is heard instead of the schedule. */

type RuntimeModule = typeof RuntimeNs;
const RUNTIME_URL = "/app/features/player/model/runtime.ts";

async function configure(page: Page, withTrackText: boolean, title = "Slow Morning"): Promise<void> {
  await page.evaluate(
    async ({ url, withText, title }) => {
      const mod = (await import(/* @vite-ignore */ url)) as RuntimeModule;
      const wav = (seconds: number): string => {
        const rate = 8_000;
        const bytes = rate * seconds * 2;
        const buf = new ArrayBuffer(44 + bytes);
        const v = new DataView(buf);
        const put = (o: number, s: string): void => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
        put(0, "RIFF"); v.setUint32(4, 36 + bytes, true); put(8, "WAVE"); put(12, "fmt ");
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
        put(36, "data"); v.setUint32(40, bytes, true);
        return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
      };
      const url1 = wav(60);
      const t0 = Date.now();
      const items = [{ channelId: "default", itemId: "a", trackId: "a", mediaUrl: url1, startUtcMs: t0 - 5_000, durationMs: 55_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false }];
      mod.configurePlayer({
        sources: { fetchServerTime: () => Promise.resolve(Date.now()), fetchTimeline: () => Promise.resolve(items) },
        ...(withText ? { trackInfo: () => ({ title, artist: withText && title !== "Slow Morning" ? title : "The Quiet Hours", album: "Late Sessions", coverUrl: null }) } : {}),
      });
    },
    { url: RUNTIME_URL, withText: withTrackText, title },
  );
}

const bar = (page: Page) => page.getByRole("region", { name: "Player" });

test("a track on the DJ's deck takes over from the schedule, and the schedule returns when the show ends", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let url = "";
  let live = true;
  await page.route("**/api/studio/sync**", (route) => {
    const deck = { trackId: "d", cueMs: null, playing: true, positionMs: 0, positionAtUtcMs: Date.now() - 3_000, gainDb: 0, eq: { lowDb: 0, midDb: 0, highDb: 0 }, pfl: false };
    const empty = { ...deck, trackId: null, playing: false };
    return route.fulfill({
      json: {
        status: "ok", sessionId: "desk-1", live, lastSeq: 3, nextPollSeconds: 1, commands: [],
        snapshot: { seq: 3, asOfUtcMs: Date.now(), live, mode: "dj_desk", title: null, decks: { A: deck, B: empty }, crossfader: { position: -1, curve: "equal_power" }, micMuted: {}, autodj: { ducked: false, targetGainLinear: 1 }, queueSeq: 0 },
        deskTracks: { d: { url, title: "Desk Song", artist: "The DJ", durationMs: 60_000, gainDb: 0 } },
        deskHoldMs: 8_000,
      },
    });
  });
  await openPage(page, "/schedule", { width: 1280 }, "light");
  url = await page.evaluate(() => {
    const rate = 8_000;
    const bytes = rate * 60 * 2;
    const buf = new ArrayBuffer(44 + bytes);
    const v = new DataView(buf);
    const put = (o: number, s: string): void => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
    put(0, "RIFF"); v.setUint32(4, 36 + bytes, true); put(8, "WAVE"); put(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    put(36, "data"); v.setUint32(40, bytes, true);
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  });
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page)).toContainText("Desk Song");
  live = false;
  await expect(bar(page)).toContainText("Slow Morning", { timeout: 10_000 });
  await expect(bar(page)).not.toContainText("Desk Song");
  expect(errors).toEqual([]);
});
