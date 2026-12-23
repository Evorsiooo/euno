import { expect, test, type Page } from "@playwright/test";
import type * as SessionNs from "../app/features/player/model/playbackSession";

type SessionModule = typeof SessionNs;

const SESSION_URL = "/app/features/player/model/playbackSession.ts";

declare global {
  interface Window {
    __player?: InstanceType<SessionModule["PlaybackSession"]>;
  }
}

/** Starts the real player session on the page: real audio elements, a real audio context, a fake server. */
async function startPlayer(page: Page, scenario: "two-tracks" | "broken-file"): Promise<void> {
  await page.evaluate(async ({ kind, url }) => {
    const mod = (await import(/* @vite-ignore */ url)) as SessionModule;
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
    const t0 = Date.now();
    const item = (id: string, url: string, start: number, duration: number, cue: number) => ({
      channelId: "main", itemId: id, trackId: id, mediaUrl: url, startUtcMs: start, durationMs: duration, cueInMs: cue,
      integratedLufs: null, truePeakDb: null, isJingle: false,
    });
    const items = kind === "broken-file"
      ? [item("a", "/media/missing.wav", t0 - 500, 60_000, 0)]
      : [item("a", wav(8), t0 - 500, 3_500, 0), item("b", wav(60), t0 + 2_500, 20_000, 1_000)];
    const session = new mod.PlaybackSession({
      channelId: "main",
      sources: {
        fetchServerTime: () => Promise.resolve(Date.now()),
        fetchTimeline: () => Promise.resolve(items),
      },
      page: { onWake: (run) => { window.addEventListener("online", run); return () => window.removeEventListener("online", run); } },
      elements: { A: new Audio(), B: new Audio() },
      context: new AudioContext(),
      timers: {
        setTimeout: (run, ms) => window.setTimeout(run, ms),
        clearTimeout: (id) => window.clearTimeout(id),
        setInterval: (run, ms) => window.setInterval(run, ms),
        clearInterval: (id) => window.clearInterval(id),
      },
      monoNow: () => performance.now(),
      random: () => Math.random(),
      canPreservePitch: true,
      settings: {
        machine: { reconnectBaseDelayMs: 300 },
        afk: { enabled: false, idlePromptAfterMs: 7_200_000, autoPauseAfterPromptMs: 300_000 },
        idleCheckIntervalMs: 15_000, deckPreRollMs: 400, rateRampStepMs: 50,
      clockSamples: 1,
      clockMaxRttMs: 2_000,
      clockStaleAfterMs: 60_000, clockTrackMaxRttMs: 5_000, clockHistorySize: 8, outputMaxLatencyMs: 1_000,
      exactStart: { headMs: 5_000, maxKb: 512, toleranceMs: 30, swapMs: 30, checkMs: 100 },
      handoffFadeMs: 300, tiers: {}, healthSampleMs: 5_000, requestTimeoutSeconds: undefined,
      },
    });
    window.__player = session;
    // Play is pressed like a listener presses it: WebKit may never let the audio context start outside a click.
    window.addEventListener("click", () => session.play(), { capture: true });
  }, { kind: scenario, url: SESSION_URL });
  await page.mouse.click(10, 10);
}

/**
 * The status, pressing Play again while the browser has not answered the audio request, as a listener would: WebKit now
 * and then never answers the first one, and the player asks again on every press.
 */
async function statusAsListener(page: Page): Promise<string | undefined> {
  const status = await page.evaluate(() => window.__player?.getSnapshot().status);
  if (status === "unlocking") await page.mouse.click(10, 10);
  return status;
}

test("the player session plays a real file and hands over to the next track", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await startPlayer(page, "two-tracks");
  await expect.poll(() => statusAsListener(page), { timeout: 10_000 }).toBe("playing");
  await expect.poll(() => page.evaluate(() => window.__player?.getSnapshot().current?.itemId)).toBe("a");
  await expect.poll(() => page.evaluate(() => window.__player?.getSnapshot().current?.itemId), { timeout: 10_000 }).toBe("b");
  expect(await page.evaluate(() => window.__player?.getSnapshot().status)).toBe("playing");
  await page.evaluate(() => window.__player?.close());
  expect(errors).toEqual([]);
});

test("a missing file gives a generic recovering status, never an error on the page", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await startPlayer(page, "broken-file");
  await expect.poll(() => statusAsListener(page), { timeout: 10_000 }).toBe("recovering");
  await page.evaluate(() => window.__player?.close());
  expect(errors).toEqual([]);
});
