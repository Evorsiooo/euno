import type { Page } from "@playwright/test";
import type * as RuntimeNs from "../app/features/player/model/runtime";

const RUNTIME_URL = "/app/features/player/model/runtime.ts";

/** A sixty second track that started five seconds ago. */
export async function playOne(page: Page): Promise<void> {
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
