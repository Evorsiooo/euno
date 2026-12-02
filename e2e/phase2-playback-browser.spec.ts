import { expect, test, type Page } from "@playwright/test";
import type * as CoreModuleNs from "../core/index";

type CoreModule = typeof CoreModuleNs;

const CORE_URL = "/core/index.ts";

declare global {
  interface Window {
    __host?: {
      send(build: (now: CoreModuleNs.MonoMs) => CoreModuleNs.PlaybackEvent): void;
      status(): string;
      log: string[];
      decks: Record<"A" | "B", HTMLAudioElement>;
      state(): CoreModuleNs.PlaybackState;
    };
  }
}

/**
 * Installs a small host on the page: two real audio elements, a real
 * AudioContext, and real media and network events feeding the playback machine.
 * `scenario` picks the timeline: the second track overlaps the first.
 */
async function installHost(page: Page, scenario: "good" | "bad-media"): Promise<void> {
  await page.evaluate(
    async ({ coreUrl, kind }) => {
      const core = (await import(/* @vite-ignore */ coreUrl)) as CoreModule;
      const makeWavUrl = (seconds: number): string => {
        const sampleRate = 8_000;
        const dataBytes = sampleRate * seconds * 2;
        const buf = new ArrayBuffer(44 + dataBytes);
        const v = new DataView(buf);
        const put = (o: number, s: string): void => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
        put(0, "RIFF"); v.setUint32(4, 36 + dataBytes, true); put(8, "WAVE"); put(12, "fmt ");
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
        put(36, "data"); v.setUint32(40, dataBytes, true);
        return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
      };
      const now0 = Date.now();
      const url1 = kind === "bad-media" ? "/media/does-not-exist.wav" : makeWavUrl(8);
      const items = core.parseScheduledTimeline([
        { channelId: "c", itemId: "t1", trackId: "t1", mediaUrl: url1, startUtcMs: now0 - 500, durationMs: 3_500, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false },
        { channelId: "c", itemId: "t2", trackId: "t2", mediaUrl: makeWavUrl(8), startUtcMs: now0 + 2_500, durationMs: 4_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false },
      ]).items;

      const decks = { A: new Audio(), B: new Audio() } as Record<"A" | "B", HTMLAudioElement>;
      const generation: Record<"A" | "B", number> = { A: 0, B: 0 };
      const expectedPause: Record<"A" | "B", boolean> = { A: false, B: false };
      const log: string[] = [];
      const audioCtx = new AudioContext();
      let state = core.createPlaybackState({ channelId: "c" });
      let wakeTimer: number | undefined;
      const mono = (): CoreModuleNs.MonoMs => core.monoMs(performance.now());

      const play = (deck: "A" | "B", positionMs: number): void => {
        const el = decks[deck];
        if (Math.abs(el.currentTime * 1_000 - positionMs) > 300) el.currentTime = positionMs / 1_000;
        void el.play().catch(() => log.push(`play-blocked-${deck}`));
      };
      const stop = (deck: "A" | "B", release: boolean): void => {
        expectedPause[deck] = true;
        decks[deck].pause();
        if (release) { decks[deck].removeAttribute("src"); decks[deck].load(); }
      };

      const execute = (cmd: CoreModuleNs.PlaybackCommand): void => {
        log.push(cmd.type);
        switch (cmd.type) {
          case "unlock_audio": void audioCtx.resume().then(() => host.send((now) => ({ type: "audio_unlocked", now }))); break;
          case "load_deck": {
            const el = decks[cmd.deck];
            generation[cmd.deck] = cmd.generation;
            expectedPause[cmd.deck] = false;
            el.muted = true; el.preload = "auto"; el.src = cmd.item.mediaUrl;
            el.addEventListener("canplay", () => {
              if (generation[cmd.deck] === cmd.generation) { el.currentTime = cmd.startPositionMs / 1_000; host.send((now) => ({ type: "deck_ready", now, deck: cmd.deck, generation: cmd.generation, durationMs: Math.round(el.duration * 1_000) })); }
            }, { once: true });
            break;
          }
          case "play_deck": expectedPause[cmd.deck] = false; play(cmd.deck, cmd.positionMs); break;
          case "pause_deck": stop(cmd.deck, false); break;
          case "release_deck": stop(cmd.deck, true); break;
          case "seek_deck": decks[cmd.deck].currentTime = cmd.positionMs / 1_000; break;
          case "set_deck_rate": decks[cmd.deck].playbackRate = cmd.rate; break;
          case "schedule_transition": {
            const { toDeck, toGeneration, toStartPositionMs } = cmd;
            window.setTimeout(() => { if (generation[toDeck] === toGeneration) { expectedPause[toDeck] = false; play(toDeck, toStartPositionMs); } }, Math.max(0, cmd.startsAtUtcMs - Date.now()));
            break;
          }
          case "resync_clock": host.send((now) => ({ type: "clock_synced", now, serverNowUtcMs: core.utcMs(Date.now()) })); break;
          case "request_timeline_refresh": host.send((now) => ({ type: "timeline_loaded", now, items, serverNowUtcMs: core.utcMs(Date.now()) })); break;
          case "cancel_transition": break;
        }
      };

      const host = {
        log,
        decks,
        state: () => state,
        status: () => core.derivePlaybackStatus(state, mono()),
        send(build: (now: CoreModuleNs.MonoMs) => CoreModuleNs.PlaybackEvent): void {
          const result = core.reducePlayback(state, build(mono()), { reconnectBaseDelayMs: 300 });
          state = result.state;
          result.commands.forEach(execute);
          window.clearTimeout(wakeTimer);
          if (result.nextWakeMono !== null) {
            wakeTimer = window.setTimeout(() => host.send((now) => ({ type: "wake", now, randomUnit: Math.random() })), Math.max(0, result.nextWakeMono - performance.now()));
          }
        },
      };
      for (const deck of ["A", "B"] as const) {
        const el = decks[deck];
        el.addEventListener("timeupdate", () => host.send((now) => ({ type: "deck_progress", now, deck, generation: generation[deck], mediaMs: core.mediaMs(el.currentTime * 1_000) })));
        el.addEventListener("error", () => host.send((now) => ({ type: "deck_error", now, deck, generation: generation[deck], code: "network", randomUnit: Math.random() })));
        el.addEventListener("pause", () => { if (!expectedPause[deck] && !el.ended) host.send((now) => ({ type: "deck_paused", now, deck, generation: generation[deck] })); });
      }
      window.addEventListener("online", () => host.send((now) => ({ type: "woke", now, randomUnit: Math.random() })));
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") host.send((now) => ({ type: "woke", now, randomUnit: Math.random() })); });
      audioCtx.addEventListener("statechange", () => { if (audioCtx.state !== "running") host.send((now) => ({ type: "audio_interrupted", now })); });
      window.__host = host;
      host.send((now) => ({ type: "user_play", now }));
      host.send((now) => ({ type: "timeline_loaded", now, items, serverNowUtcMs: core.utcMs(Date.now()) }));
    },
    { coreUrl: CORE_URL, kind: scenario },
  );
}

test("real audio elements: play, hand off to the next track, survive a system pause", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");
  await page.mouse.click(10, 10);
  await installHost(page, "good");

  await expect.poll(() => page.evaluate(() => window.__host?.status())).toBe("playing");
  await expect.poll(() => page.evaluate(() => (window.__host?.decks.A.currentTime ?? 0) > 0.3 && !window.__host?.decks.A.paused)).toBe(true);

  // Track 2 starts 2.5 s into the schedule; its deck takes over with the first one released.
  await expect.poll(() => page.evaluate(() => window.__host?.state().transport), { timeout: 8_000 }).toMatchObject({ kind: "playing", deck: "B" });
  expect(await page.evaluate(() => window.__host?.decks.B.paused)).toBe(false);
  expect(await page.evaluate(() => window.__host?.decks.A.getAttribute("src"))).toBeNull();

  // The system stops the element (phone call, headphones unplugged): the listener sees "idle", not an error.
  await page.evaluate(() => window.__host?.decks.B.pause());
  await expect.poll(() => page.evaluate(() => window.__host?.status())).toBe("idle");
  expect(await page.evaluate(() => window.__host?.log.filter((c) => c === "load_deck").length)).toBe(2);
  expect(pageErrors).toEqual([]);
});

test("real network events and a failing media file: generic recovery, clock resync on reconnect", async ({ context, page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");
  await page.mouse.click(10, 10);
  await installHost(page, "bad-media");

  // The first file does not exist: the machine recovers with backoff and shows a generic status.
  await expect.poll(() => page.evaluate(() => window.__host?.status())).toBe("recovering");
  expect(await page.evaluate(() => window.__host?.state().retryStreak)).toBeGreaterThanOrEqual(1);

  const resyncsBefore = await page.evaluate(() => window.__host?.log.filter((c) => c === "resync_clock").length ?? 0);
  await context.setOffline(true);
  await context.setOffline(false);
  await expect.poll(() => page.evaluate(() => window.__host?.log.filter((c) => c === "resync_clock").length ?? 0)).toBeGreaterThan(resyncsBefore);
  expect(pageErrors).toEqual([]);
});
