import { expect, test } from "@playwright/test";
import type * as PlayerNs from "../packages/client/src/player";

type PlayerModule = typeof PlayerNs;

const PLAYER_URL = "/packages/client/src/player.ts";
/** A station on another address than the page, answered by the test. */
const STATION = "https://station.test";

declare global {
  interface Window {
    __euno?: ReturnType<PlayerModule["createEunoPlayer"]>;
  }
}

test("the headless player plays a station from another website, and stops asking when paused", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const asked: string[] = [];
  await page.goto("/");
  // A real file the page can play without going through the routed station (WebKit is unreliable with routed media).
  const media = await page.evaluate(() => {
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
  await page.route(`${STATION}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    asked.push(path);
    const now = Date.now();
    const answers: Record<string, unknown> = {
      "/api/clock": { ok: true, serverTimeUtcMs: now },
      "/api/timeline": {
        ok: true,
        serverTimeUtcMs: now,
        items: [{ channelId: "default", itemId: "i1", trackId: "a", mediaUrl: media, startUtcMs: now - 1_000, durationMs: 55_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false }],
        tracks: { a: { title: "First song", artist: "Someone", album: "", coverUrl: "/covers/a.webp" } },
      },
      "/api/studio/sync": { ok: true, live: false, nextPollSeconds: 1 },
      "/api/station-settings": { ok: true, settings: {} },
    };
    await route.fulfill({
      status: path in answers ? 200 : 404,
      headers: { "access-control-allow-origin": "*" },
      json: answers[path] ?? {},
    });
  });
  await page.evaluate(async ({ url, station }) => {
    const mod = (await import(/* @vite-ignore */ url)) as PlayerModule;
    const player = mod.createEunoPlayer({ baseUrl: station, voice: false });
    window.__euno = player;
    window.addEventListener("click", () => player.play(), { capture: true });
  }, { url: PLAYER_URL, station: STATION });

  const state = () => page.evaluate(() => window.__euno?.getState());
  await page.mouse.click(10, 10);
  await expect.poll(async () => {
    const status = (await state())?.status;
    // As a listener would: WebKit now and then never answers the first request to start sound.
    if (status === "unlocking") await page.mouse.click(10, 10);
    return status;
  }, { timeout: 10_000 }).toBe("playing");
  await expect.poll(async () => (await state())?.track).toEqual({ title: "First song", artist: "Someone", album: "", coverUrl: `${STATION}/covers/a.webp` });
  await expect.poll(() => asked.filter((path) => path === "/api/studio/sync").length).toBeGreaterThan(1);

  await page.evaluate(() => window.__euno?.pause());
  await expect.poll(async () => (await state())?.wantsPlay).toBe(false);
  await page.waitForTimeout(500);
  const before = asked.length;
  await page.waitForTimeout(2_500);
  expect(asked.length).toBe(before);

  await page.evaluate(() => window.__euno?.destroy());
  expect(errors).toEqual([]);
});
