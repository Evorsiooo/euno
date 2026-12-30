import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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
      /** How each scheduled transition was started: on the audio clock, or by a timer. */
      starts: string[];
      /** Wall-clock time of each seek the machine asked for, and the server time the tempo plan of track 2 ends. */
      seekTimes: number[];
      /** Wall-clock time of each `set_deck_rate` command (the first one is the plan's own). */
      rateTimes: number[];
      /** What each seek was asked for and what the element reported at that moment (diagnostics for real-engine behaviour). */
      seekInfo: { atUtcMs: number; targetMs: number; elementMs: number; rate: number }[];
      tempoPlanEndUtcMs: number;
      gains: Record<"A" | "B", GainNode>;
      decks: Record<"A" | "B", HTMLAudioElement>;
      state(): CoreModuleNs.PlaybackState;
    };
  }
}

/**
 * Installs a small host on the page: two real audio elements, a real
 * AudioContext, and real media and network events feeding the playback machine.
 * `scenario` picks the timeline: the second track overlaps the first, and in
 * `tempo` it also plays faster through the overlap and eases back to normal speed.
 */
async function installHost(page: Page, scenario: "good" | "bad-media" | "tempo" | "stall", stallUrl = ""): Promise<void> {
  await page.evaluate(
    async ({ coreUrl, kind, stallUrl: stallSrc }) => {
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
      const url1 = kind === "bad-media" ? "/media/does-not-exist.wav" : kind === "stall" ? stallSrc : makeWavUrl(8);
      // In the tempo scenario track 2 stays on air well past its plan: the last checks run after the plan, and a slow runner
      // used to reach them when the track had already ended.
      // Track 2's file is 120 s on purpose: WebKit (Linux build) reports a position far ahead of the sound for a routed element whose rate changes, and a short file would be run off its end (ADR 0001, decision 9).
      // A missing file keeps its turn: the next track must not take over while the retries are being watched, however
      // long this browser takes to say the file is missing.
      const nextAt = kind === "bad-media" ? 60_000 : 2_500;
      const timeline = ([
        { channelId: "c", itemId: "t1", trackId: "t1", mediaUrl: url1, startUtcMs: now0 - 500, durationMs: kind === "stall" || kind === "bad-media" ? 60_000 : 3_500, cueInMs: kind === "stall" ? 20_000 : 0, integratedLufs: null, truePeakDb: null, isJingle: false },
        { channelId: "c", itemId: "t2", trackId: "t2", mediaUrl: makeWavUrl(120), startUtcMs: now0 + nextAt, durationMs: kind === "tempo" ? 30_000 : 4_000, cueInMs: 1_000, integratedLufs: null, truePeakDb: null, isJingle: false, ...(kind === "tempo" ? { tempoRatio: 1.05, tempoReturnMs: 1_500 } : {}) },
      ]);
      // The stall scenario is one long track, so nothing else takes over from the stalled file.
      const items = core.parseScheduledTimeline(kind === "stall" ? timeline.slice(0, 1) : timeline).items;

      const decks = { A: new Audio(), B: new Audio() } as Record<"A" | "B", HTMLAudioElement>;
      const generation: Record<"A" | "B", number> = { A: 0, B: 0 };
      const expectedPause: Record<"A" | "B", boolean> = { A: false, B: false };
      const log: string[] = [];
      const seekTimes: number[] = [];
      const rateTimes: number[] = [];
      const seekInfo: { atUtcMs: number; targetMs: number; elementMs: number; rate: number }[] = [];
      const audioCtx = new AudioContext();
      // Each deck's sound goes through its own gain node, so fades run on the audio clock.
      const gains = { A: audioCtx.createGain(), B: audioCtx.createGain() } as Record<"A" | "B", GainNode>;
      const starts: string[] = [];
      /** The incoming element starts this long before the moment it must be heard; its gain opens on the audio clock. */
      const preRollMs = 400;
      for (const deck of ["A", "B"] as const) {
        audioCtx.createMediaElementSource(decks[deck]).connect(gains[deck]).connect(audioCtx.destination);
      }
      let state = core.createPlaybackState({ channelId: "c" });
      let wakeTimer: number | undefined;
      const mono = (): CoreModuleNs.MonoMs => core.monoMs(performance.now());

      const play = (deck: "A" | "B", positionMs: number): void => {
        const el = decks[deck];
        if (Math.abs(el.currentTime * 1_000 - positionMs) > 300) el.currentTime = positionMs / 1_000;
        void el.play().catch(() => log.push(`play-blocked-${deck}`));
      };
      const rampTimers: Partial<Record<"A" | "B", number>> = {};
      // The server time the machine itself had when it gave its latest commands. Commands are timed with this and not with
      // `Date.now()`: the two differ by a few milliseconds, which misfiles a correction made right as the tempo plan ends.
      let machineUtcMs = Date.now();
      const stop = (deck: "A" | "B", release: boolean): void => {
        expectedPause[deck] = true;
        if (release) window.clearInterval(rampTimers[deck]);
        decks[deck].pause();
        if (release) { decks[deck].removeAttribute("src"); decks[deck].load(); }
      };

      const scheduleTransition = (cmd: Extract<CoreModuleNs.PlaybackCommand, { type: "schedule_transition" }>): void => {
        const { toDeck, fromDeck, toGeneration, toStartPositionMs } = cmd;
        const delayMs = Math.max(0, cmd.startsAtUtcMs - Date.now());
        // The fade is placed on the audio clock: it starts at `when` however late the page's timers run.
        const when = audioCtx.currentTime + delayMs / 1_000;
        const fadeS = cmd.fadeMs / 1_000;
        const ramp = (deck: "A" | "B", from: number, to: number): void => {
          const g = gains[deck].gain;
          g.cancelScheduledValues(0);
          g.setValueAtTime(from, audioCtx.currentTime);
          g.setValueAtTime(from, when);
          if (fadeS > 0) g.linearRampToValueAtTime(to, when + fadeS); else g.setValueAtTime(to, when);
        };
        ramp(toDeck, 0, cmd.toGain);
        ramp(fromDeck, cmd.fromGain, 0);
        const begin = (positionMs: number): void => { if (generation[toDeck] === toGeneration) { expectedPause[toDeck] = false; play(toDeck, positionMs); } };
        // A media element cannot start on the audio clock, so it starts a little early (silent, gain 0) when
        // the file has lead-in before its start point; only the moment it becomes audible is exact.
        const preRoll = Math.min(preRollMs, toStartPositionMs, delayMs);
        if (preRoll > 0) {
          starts.push("audio-clock");
          window.setTimeout(() => begin(toStartPositionMs - preRoll + Math.max(0, preRoll - (cmd.startsAtUtcMs - Date.now()))), delayMs - preRoll);
        } else {
          // No lead-in (the file starts at its first sample): the element itself must start now, by timer.
          starts.push("timer");
          window.setTimeout(() => begin(toStartPositionMs), delayMs);
        }
      };

      // The return to normal speed runs here, on a timer, from the plan the machine sent; the machine never steps the rate.
      const runRamp = (cmd: Extract<CoreModuleNs.PlaybackCommand, { type: "ramp_deck_rate" }>): void => {
        window.clearInterval(rampTimers[cmd.deck]);
        const step = (): void => {
          if (generation[cmd.deck] !== cmd.generation) { window.clearInterval(rampTimers[cmd.deck]); return; }
          const into = Date.now() - cmd.startsAtUtcMs;
          const progress = cmd.durationMs === 0 ? (into >= 0 ? 1 : 0) : Math.min(1, Math.max(0, into / cmd.durationMs));
          decks[cmd.deck].playbackRate = cmd.fromRate + (cmd.toRate - cmd.fromRate) * progress;
          if (progress >= 1) window.clearInterval(rampTimers[cmd.deck]);
        };
        step();
        rampTimers[cmd.deck] = window.setInterval(step, 50);
      };

      const adjustDeck = (cmd: Extract<CoreModuleNs.PlaybackCommand, { type: "seek_deck" | "set_deck_rate" | "ramp_deck_rate" }>): void => {
        if (cmd.type === "seek_deck") { seekTimes.push(machineUtcMs); seekInfo.push({ atUtcMs: Date.now(), targetMs: cmd.positionMs, elementMs: Math.round(decks[cmd.deck].currentTime * 1_000), rate: decks[cmd.deck].playbackRate }); decks[cmd.deck].currentTime = cmd.positionMs / 1_000; }
        else if (cmd.type === "set_deck_rate") { rateTimes.push(machineUtcMs); decks[cmd.deck].playbackRate = cmd.rate; }
        else runRamp(cmd);
      };

      const execute = (cmd: CoreModuleNs.PlaybackCommand): void => {
        log.push(cmd.type);
        switch (cmd.type) {
          case "unlock_audio": void audioCtx.resume().then(() => host.send((now) => ({ type: "audio_unlocked", now }))); break;
          case "load_deck": {
            const el = decks[cmd.deck];
            gains[cmd.deck].gain.cancelScheduledValues(0);
            gains[cmd.deck].gain.value = cmd.gain;
            generation[cmd.deck] = cmd.generation;
            expectedPause[cmd.deck] = false;
            window.clearInterval(rampTimers[cmd.deck]);
            // Tempo matching only changes speed, never pitch. The real player must check `preservesPitch` first and report `allowTempoMatch` false where it is missing; this test page runs where it exists.
            el.preservesPitch = true;
            el.playbackRate = 1;
            el.muted = true; el.preload = "auto"; el.src = cmd.item.mediaUrl;
            el.addEventListener("canplay", () => {
              if (generation[cmd.deck] === cmd.generation) { el.currentTime = cmd.startPositionMs / 1_000; host.send((now) => ({ type: "deck_ready", now, deck: cmd.deck, generation: cmd.generation, durationMs: Math.round(el.duration * 1_000) })); }
            }, { once: true });
            break;
          }
          case "play_deck": expectedPause[cmd.deck] = false; play(cmd.deck, cmd.positionMs); break;
          case "pause_deck": stop(cmd.deck, false); break;
          case "release_deck": stop(cmd.deck, true); break;
          case "schedule_transition": scheduleTransition(cmd); break;
          case "resync_clock": host.send((now) => ({ type: "clock_synced", now, serverNowUtcMs: core.utcMs(Date.now()) })); break;
          case "request_timeline_refresh": host.send((now) => ({ type: "timeline_loaded", now, items, serverNowUtcMs: core.utcMs(Date.now()) })); break;
          case "cancel_transition": break;
          case "report_failure": break;
          default: adjustDeck(cmd);
        }
      };

      const host = {
        log,
        starts,
        seekTimes,
        rateTimes,
        seekInfo,
        // Track 2 starts at now0 + 2,500 ms; the tempo plan holds 500 ms (the overlap) and returns over 1,500 ms.
        tempoPlanEndUtcMs: now0 + 2_500 + 500 + 1_500,
        gains,
        decks,
        state: () => state,
        status: () => core.derivePlaybackStatus(state, mono()),
        send(build: (now: CoreModuleNs.MonoMs) => CoreModuleNs.PlaybackEvent): void {
          const event = build(mono());
          const result = core.reducePlayback(state, event, { reconnectBaseDelayMs: 300, stallThresholdMs: kind === "stall" ? 1_500 : 8_000 });
          state = result.state;
          if (state.clock !== null) machineUtcMs = state.clock.utc + (event.now - state.clock.atMono);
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
    { coreUrl: CORE_URL, kind: scenario, stallUrl },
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
  // The fade ran on the audio clock: track 2 has lead-in before its start point, so it was started early and gated by gain.
  expect(await page.evaluate(() => window.__host?.starts)).toEqual(["audio-clock"]);
  await expect.poll(() => page.evaluate(() => window.__host?.gains.B.gain.value ?? 0)).toBeGreaterThan(0.9);
  expect(await page.evaluate(() => window.__host?.gains.A.gain.value ?? 1)).toBeLessThan(0.1);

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

test("tempo matching on real audio elements: the incoming deck plays faster with pitch kept, then eases back to normal speed", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");
  await page.mouse.click(10, 10);
  await installHost(page, "tempo");

  // The standby deck is loaded early and gets its speed right away, before it is heard.
  await expect.poll(() => page.evaluate(() => window.__host?.decks.B.playbackRate ?? 1), { timeout: 8_000 }).toBeGreaterThan(1.04);
  expect(await page.evaluate(() => window.__host?.decks.B.preservesPitch)).toBe(true);
  expect(await page.evaluate(() => window.__host?.log.includes("ramp_deck_rate"))).toBe(true);

  // After the overlap and the return, the deck plays at normal speed and was not seeked during the plan.
  await expect.poll(() => page.evaluate(() => window.__host?.state().transport), { timeout: 8_000 }).toMatchObject({ kind: "playing", deck: "B" });
  await expect.poll(() => page.evaluate(() => window.__host?.decks.B.playbackRate ?? 2), { timeout: 8_000 }).toBeCloseTo(1, 3);
  // The machine does not correct drift while the plan runs. (After it, the real engine may seek: that is real-device data, not a failure here.)
  expect(await page.evaluate(() => window.__host?.seekTimes.filter((at) => at < (window.__host?.tempoPlanEndUtcMs ?? 0)))).toEqual([]);
  // Nor a speed nudge: the only rate command before the plan ends is the plan's own.
  expect(await page.evaluate(() => window.__host?.rateTimes.filter((at) => at < (window.__host?.tempoPlanEndUtcMs ?? 0)).length)).toBe(1);
  // Record what the engine did after the plan (real-device data for the roadmap).
  console.log("tempo-test seeks after plan end (ms):", JSON.stringify(await page.evaluate(() => window.__host?.seekTimes.map((at) => at - (window.__host?.tempoPlanEndUtcMs ?? 0)))));
  console.log("tempo-test seek details:", JSON.stringify(await page.evaluate(() => window.__host?.seekInfo)));
  expect(await page.evaluate(() => window.__host?.decks.B.paused)).toBe(false);
  expect(pageErrors).toEqual([]);
});

/**
 * A real server that sends the start of a WAV file and then goes silent without closing the
 * connection, the way a dead mobile link or an overloaded host does. The element plays what it
 * has, runs dry and stalls for real; the machine must notice and recover with a generic status.
 */
function startStallingServer(sendSeconds: number): Promise<{ server: Server; url: string }> {
  const sampleRate = 8_000;
  const fullBytes = sampleRate * 600 * 2; // a long file, so the browser does not wait to read all of it before it starts
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + fullBytes, 4); header.write("WAVE", 8); header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write("data", 36); header.writeUInt32LE(fullBytes, 40);
  const head = Buffer.concat([header, Buffer.alloc(sampleRate * sendSeconds * 2)]);
  return new Promise((resolve) => {
    const total = header.length + fullBytes;
    const server = createServer((req, res) => {
      // Browsers ask for the file in ranges. Honour them, so only the first `sendSeconds` of sound ever exist.
      const range = /^bytes=(\d+)-/.exec(req.headers.range ?? "");
      const start = range === null ? 0 : Number(range[1]);
      const common = { "content-type": "audio/wav", "accept-ranges": "bytes", "access-control-allow-origin": "*", "cache-control": "no-store" };
      if (range === null) res.writeHead(200, { ...common, "content-length": String(total) });
      else res.writeHead(206, { ...common, "content-length": String(total - start), "content-range": `bytes ${start}-${total - 1}/${total}` });
      if (start < head.length) res.write(head.subarray(start));
      // Never ends: the connection stays open until the test closes the server.
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/stall.wav` }));
  });
}

test("a media stream that stops mid-file: the stall is noticed and recovery starts with a generic status", async ({ page }) => {
  const stalling = await startStallingServer(24);
  try {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    await page.goto("/");
    await page.mouse.click(10, 10);
    await installHost(page, "stall", stalling.url);

    // The track starts 20 s in, where the last of the sent sound is, and plays a moment.
    await expect.poll(() => page.evaluate(() => (window.__host?.decks.A.currentTime ?? 0) > 20.3), { timeout: 8_000 }).toBe(true);
    // Then no more data comes: the machine counts the silence as a stall and starts the generic recovery.
    await expect.poll(() => page.evaluate(() => window.__host?.status()), { timeout: 15_000 }).toBe("recovering");
    expect(await page.evaluate(() => window.__host?.state().retryStreak)).toBeGreaterThanOrEqual(1);
    expect(pageErrors).toEqual([]);
  } finally {
    stalling.server.closeAllConnections();
    stalling.server.close();
  }
});
