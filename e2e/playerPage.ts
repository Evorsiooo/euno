import type { Page } from "@playwright/test";
import type * as RuntimeNs from "../app/features/player/model/runtime";

/** A player given one real (made) sound file, and its bar. */

export type RuntimeModule = typeof RuntimeNs;
export const RUNTIME_URL = "/app/features/player/model/runtime.ts";

export async function configure(page: Page, withTrackText: boolean, title = "Slow Morning"): Promise<void> {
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
        // A quiet 440 Hz tone, so the level meter has something to read.
        for (let i = 0; i < rate * seconds; i += 1) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 4_000), true);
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

export const bar = (page: Page) => page.getByRole("region", { name: "Player" });
