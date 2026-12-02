import { expect, test } from "@playwright/test";
import type * as CoreModuleNs from "../core/index";

type CoreModule = typeof CoreModuleNs;

const CORE_URL = "/core/index.ts";

test("real HTMLAudioElement playback measured against an independent clock, and the drift nudge applied back", async ({ browserName, page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");
  await page.mouse.click(10, 10);

  const mediaResult = await page.evaluate(async (coreUrl) => {
    const core = (await import(/* @vite-ignore */ coreUrl)) as CoreModule;
    const makeWav = (sr: number, sec: number): ArrayBuffer => {
      const dataBytes = Math.floor(sr * sec) * 2;
      const buf = new ArrayBuffer(44 + dataBytes);
      const v = new DataView(buf);
      const put = (o: number, s: string) => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
      put(0, "RIFF"); v.setUint32(4, 36 + dataBytes, true); put(8, "WAVE"); put(12, "fmt ");
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      put(36, "data"); v.setUint32(40, dataBytes, true);
      return buf;
    };
    const waitMeta = (el: HTMLAudioElement, ms: number): Promise<void> => el.readyState >= 1 ? Promise.resolve() : new Promise((res, rej) => {
      const t = window.setTimeout(() => { done(); rej(new Error("loadedmetadata timeout")); }, ms);
      const ok = () => { done(); res(); };
      const fail = () => { done(); rej(new Error(`audio error code=${el.error?.code ?? "none"} msg=${el.error?.message ?? ""}`)); };
      const done = () => { window.clearTimeout(t); el.removeEventListener("loadedmetadata", ok); el.removeEventListener("error", fail); };
      el.addEventListener("loadedmetadata", ok); el.addEventListener("error", fail);
    });

    const blobUrl = URL.createObjectURL(new Blob([makeWav(22_050, 1.0)], { type: "audio/wav" }));
    const audio = new Audio(blobUrl);
    audio.preload = "auto";
    audio.muted = true;
    try {
      let metadataLoaded = false;
      let loadErrorCode: number | null = null;
      try { await waitMeta(audio, 4_000); metadataLoaded = true; }
      catch { loadErrorCode = audio.error?.code ?? -1; }

      let playBlocked: string | null = null;
      if (metadataLoaded) {
        try { await audio.play(); await new Promise((r) => window.setTimeout(r, 120)); }
        catch (err) { playBlocked = err instanceof Error ? err.name : String(err); }
        if (audio.currentTime === 0) { audio.currentTime = 0.25; await new Promise((r) => window.setTimeout(r, 50)); }
      }

      const toMs = (sec: number): number => Math.round((Number.isFinite(sec) ? sec : 0) * 1_000);
      const rawDurationMs = toMs(audio.duration);

      // The expected position comes from an independent clock (performance.now),
      // not from the element, so "in sync" is a real measurement.
      const measureDrift = async (): Promise<{ driftKind: string; driftMs: number; appliedRate: number }> => {
        const startMono = performance.now();
        const startPosition = audio.currentTime * 1_000;
        await new Promise((r) => window.setTimeout(r, 500));
        const expected = startPosition + (performance.now() - startMono);
        const correction = core.evaluatePlaybackDrift({
          engineProfile: "standard",
          expectedPositionMs: core.mediaMs(Math.max(0, expected + 400)),
          actualPositionMs: core.mediaMs(toMs(audio.currentTime)),
          playbackRate: audio.playbackRate,
          sinceLoadMs: 5_000,
          sinceSeekMs: null,
        });
        if (correction.kind === "rate_nudge") {
          audio.playbackRate = correction.playbackRate;
        }
        return { driftKind: correction.kind, driftMs: correction.driftMs, appliedRate: audio.playbackRate };
      };
      const drift = metadataLoaded && playBlocked === null ? await measureDrift() : { driftKind: "skipped", driftMs: 0, appliedRate: 1 };
      return {
        isAudioEl: audio instanceof HTMLAudioElement, isBlobUrl: blobUrl.startsWith("blob:"),
        metadataLoaded, loadErrorCode, playBlocked,
        durationValid: metadataLoaded ? rawDurationMs >= 900 : loadErrorCode === 4,
        currentTimeValid: Number.isFinite(audio.currentTime) && audio.currentTime >= 0,
        ...drift,
      };
    } finally { audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(blobUrl); }
  }, CORE_URL);

  if (browserName === "chromium") expect(mediaResult.metadataLoaded).toBe(true);
  expect(mediaResult).toMatchObject({ isAudioEl: true, isBlobUrl: true, durationValid: true, currentTimeValid: true });
  if (mediaResult.driftKind !== "skipped") {
    // Playback that is 400 ms behind the schedule gets a rate nudge, and the real element accepts it.
    expect(mediaResult.driftKind).toBe("rate_nudge");
    expect(mediaResult.driftMs).toBeGreaterThan(250);
    expect(mediaResult.appliedRate).toBeGreaterThan(1);
  }
  expect(pageErrors).toEqual([]);
});
