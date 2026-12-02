import { expect, test } from "@playwright/test";
import type * as CoreModuleNs from "../core/index";
import type * as ClientModuleNs from "../packages/client/src/index";
import { installAudioContextChaosHook } from "./chaosHelpers";

type CoreModule = typeof CoreModuleNs;
type ClientModule = typeof ClientModuleNs;

const CORE_URL = "/core/index.ts";
const CLIENT_URL = "/packages/client/src/index.ts";

test("live /api/clock RTT sync, visibilitychange wake resync, and offline/online recovery", async ({ browserName, context, page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");

  const handle = await page.evaluateHandle(async ({ coreUrl, clientUrl }) => {
    const core = (await import(/* @vite-ignore */ coreUrl)) as CoreModule;
    const clientPkg = (await import(/* @vite-ignore */ clientUrl)) as ClientModule;
    const client = clientPkg.createEunoClient({ baseUrl: window.location.origin, channelId: "default", timeoutMs: 4_000 });
    const toPingSample = (snap: { offsetMs: number; rttMs: number; anchoredAtMonoMs: number }) => {
      const sendMs = snap.anchoredAtMonoMs - snap.rttMs;
      return { clientSendMonoMs: sendMs, clientReceiveMonoMs: snap.anchoredAtMonoMs, serverTimeUtcMs: snap.offsetMs + sendMs + Math.trunc(snap.rttMs / 2) };
    };
    const tracker = new core.ServerClockTracker();
    const firstSync = await client.syncClock(3);
    if (firstSync !== null) tracker.recordSample(toPingSample(firstSync));
    const AudioCtxCtor = typeof window.AudioContext === "function" ? window.AudioContext : null;
    const audioCtx = AudioCtxCtor ? new AudioCtxCtor() : null;
    const rawLat = audioCtx?.baseLatency;
    const outputLatencyMs = typeof rawLat === "number" && Number.isFinite(rawLat) && rawLat >= 0 ? Math.round(rawLat * 1_000) : 0;
    const contextTimeSec = audioCtx ? audioCtx.currentTime : 0;
    const anchor = firstSync ? new core.AudioOutputClockAnchor({ contextTimeSec, outputLatencyMs, clientMonoMs: Math.trunc(performance.now()), clockSnapshot: firstSync }) : null;
    return { core, clientPkg, client, tracker, audioCtx, contextTimeSec, anchor, firstSync, toPingSample };
  }, { coreUrl: CORE_URL, clientUrl: CLIENT_URL });

  try {
    const initial = await page.evaluate((state) => {
      const { tracker, audioCtx, contextTimeSec, anchor, firstSync } = state;
      if (!firstSync || !anchor) return { ok: false, hasAudioCtx: false };
      const nowMono = Math.trunc(performance.now());
      const [t1, t2] = [tracker.estimateServerTimeUtcMs(nowMono), tracker.estimateServerTimeUtcMs(nowMono + 500)];
      const [a1, a2] = [anchor.contextTimeSecToServerUtcMs(contextTimeSec), anchor.contextTimeSecToServerUtcMs(contextTimeSec + 1.5)];
      const snap = tracker.getSnapshot();
      return {
        hasAudioCtx: audioCtx !== null,
        ok: firstSync.rttMs >= 0 && snap !== null && Number.isFinite(snap.offsetMs) &&
          !tracker.isClockStale(nowMono) && t1 !== null && t2 !== null && t2 - t1 === 500 &&
          a2 - a1 === 1_500 && Math.abs(anchor.serverUtcMsToContextTimeSec(a2) - (contextTimeSec + 1.5)) < 0.002,
      };
    }, handle);
    expect(initial.ok).toBe(true);
    if (browserName === "chromium") expect(initial.hasAudioCtx).toBe(true);

    await context.setOffline(true);
    const offlineCheck = await page.evaluate(async (state) => {
      try { await state.client.getClock(); return { failed: false, code: null as string | null }; }
      catch (error) { return { failed: true, code: error instanceof state.clientPkg.EunoClientError ? error.code : null }; }
    }, handle);
    expect(offlineCheck).toEqual({ failed: true, code: "NETWORK" });

    await context.setOffline(false);
    const recoveryCheck = await page.evaluate(async (state) => {
      const { client, tracker, toPingSample } = state;
      let wakeEvents = 0;
      const onWake = (): void => { wakeEvents += 1; tracker.markWakeOrNetworkRecovery(); };
      window.addEventListener("online", onWake);
      document.addEventListener("visibilitychange", onWake);
      try {
        window.dispatchEvent(new Event("online"));
        document.dispatchEvent(new Event("visibilitychange"));
        const [flaggedResync, staleOnWake] = [tracker.needsImmediateResync, tracker.isClockStale(Math.trunc(performance.now()))];
        const resynced = await client.syncClock(3);
        if (resynced !== null) tracker.recordSample(toPingSample(resynced));
        return {
          wakeEvents, flaggedResync, staleOnWake, resyncedOk: resynced !== null,
          clearedResyncFlag: !tracker.needsImmediateResync, staleAfterResync: tracker.isClockStale(Math.trunc(performance.now())),
        };
      } finally { window.removeEventListener("online", onWake); document.removeEventListener("visibilitychange", onWake); }
    }, handle);
    expect(recoveryCheck).toEqual({
      wakeEvents: 2, flaggedResync: true, staleOnWake: true, resyncedOk: true, clearedResyncFlag: true, staleAfterResync: false,
    });
  } finally {
    await page.evaluate(async (s) => { if (s.audioCtx && s.audioCtx.state !== "closed") await s.audioCtx.close(); }, handle);
    await handle.dispose();
  }
  expect(pageErrors).toEqual([]);
});

test("AudioContext interrupt chaos, stall watchdog, jittered reconnect, and tier step-down hysteresis", async ({ browserName, context, page }) => {
  const chaosPage = await context.newPage();
  const chaosErrors: string[] = [];
  chaosPage.on("pageerror", (err) => chaosErrors.push(err.message));
  try {
    await installAudioContextChaosHook(chaosPage, "interrupted");
    await chaosPage.goto("/");
    const interruptResult = await chaosPage.evaluate(async (coreUrl) => {
      const core = (await import(/* @vite-ignore */ coreUrl)) as CoreModule;
      const chaosCtx = new window.AudioContext();
      let state = core.createInitialPlaybackState({ channelId: "default", engineProfile: "webkit" });
      const unlock = core.reducePlaybackState(state, { type: "gesture_unlock", nowMonoMs: 100 });
      state = unlock.state;
      let caughtName = "";
      try { await chaosCtx.resume(); } catch (error) {
        caughtName = error instanceof Error ? error.name : String(error);
        state = core.reducePlaybackState(state, { type: "deck_error", deckId: state.activeDeck, itemId: null, code: "AUDIO_UNLOCK_INTERRUPTED", nowMonoMs: 120, randomUnit: 0.5 }).state;
      }
      const recovered = core.reducePlaybackState(state, { type: "audio_unlocked", nowMonoMs: 2_000 }).state;
      await chaosCtx.close();
      return {
        chaosState: chaosCtx.state, unlockStatus: unlock.state.status, caughtName,
        afterErrorStatus: state.status, afterErrorCode: state.errorCode,
        recoveredUnlocked: recovered.audioUnlocked, recoveredStatus: recovered.status,
      };
    }, CORE_URL);
    expect(interruptResult).toEqual({
      chaosState: "interrupted", unlockStatus: "unlocking", caughtName: "InvalidStateError",
      afterErrorStatus: "reconnecting", afterErrorCode: "AUDIO_UNLOCK_INTERRUPTED",
      recoveredUnlocked: true, recoveredStatus: "buffering",
    });
    expect(chaosErrors).toEqual([]);
  } finally { await chaosPage.close(); }

  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");

  const cleanResult = await page.evaluate(async (coreUrl) => {
    const core = (await import(/* @vite-ignore */ coreUrl)) as CoreModule;
    function runAudioSmoke() {
      if (typeof window.AudioContext !== "function") return { supported: false, ok: true };
      const ctx = new window.AudioContext();
      const [osc, gain] = [ctx.createOscillator(), ctx.createGain()];
      gain.gain.value = 0; osc.connect(gain); gain.connect(ctx.destination); osc.start();
      const ok = gain instanceof GainNode && ctx.destination instanceof AudioDestinationNode && ctx.sampleRate > 0;
      osc.stop(); osc.disconnect(); gain.disconnect(); void ctx.close();
      return { supported: true, ok };
    }

    function runStallAndReconnect() {
      const startUtc = 1_700_000_000_000;
      const items = [{
        channelId: "default", itemId: "item-1", trackId: "track-1", mediaUrl: "/media/track-1.opus",
        startUtcMs: startUtc, durationMs: 60_000, trimStartMs: 0, cueInMs: 0, cueOutMs: 60_000, integratedLufs: -14, isJingle: false,
      }];
      let s = core.createInitialPlaybackState({ channelId: "default" });
      s = core.reducePlaybackState(s, { type: "gesture_unlock", nowMonoMs: 1_000 }).state;
      s = core.reducePlaybackState(s, { type: "audio_unlocked", nowMonoMs: 1_050 }).state;
      s = core.reducePlaybackState(s, { type: "load_timeline", items, serverNowUtcMs: startUtc + 10_000, nowMonoMs: 1_100 }).state;
      s = core.reducePlaybackState(s, { type: "deck_ready", deckId: "A", itemId: "item-1", durationMs: 60_000, nowMonoMs: 1_150 }).state;
      const playingStatus = s.status;
      s = core.reducePlaybackState(s, { type: "deck_progress", deckId: "A", itemId: "item-1", mediaPositionMs: 10_200, nowMonoMs: 1_350 }).state;
      s = core.reducePlaybackState(s, { type: "tick", nowMonoMs: 10_000, serverNowUtcMs: startUtc + 18_850, randomUnit: 0.75 }).state;
      const stalledStatus = s.status;
      const recTick = core.reducePlaybackState(s, { type: "tick", nowMonoMs: 10_100, serverNowUtcMs: startUtc + 18_950, randomUnit: 0.75 });
      const recCmd = recTick.commands.find((c) => c.type === "schedule_reconnect");
      s = core.reducePlaybackState(recTick.state, { type: "network_online", nowMonoMs: 10_500 }).state;
      s = core.reducePlaybackState(s, { type: "deck_progress", deckId: "A", itemId: "item-1", mediaPositionMs: 19_200, nowMonoMs: 10_600 }).state;
      return { playingStatus, stalledStatus, reconnectingStatus: recTick.state.status, reconnectDelayMs: recCmd?.delayMs ?? -1, recoveredStatus: s.status, recoveredAttempt: s.reconnectAttempt };
    }

    function runTierLadder() {
      const pressured = { frameDropRatio: 0.4, audioGlitchCount: 2, eventLoopLagMs: 110 };
      const healthy = { frameDropRatio: 0.01, audioGlitchCount: 0, eventLoopLagMs: 10 };
      const stepMany = (st: ReturnType<typeof core.createTierLadderState>, ts: readonly number[], active: boolean) =>
        ts.reduce((acc, t) => core.evaluateDeviceTierStep(acc, pressured, t, active), st);
      const snap = (t: ReturnType<typeof core.createTierLadderState>) => ({ audio: t.audioTier, visual: t.visualTier, pending: t.pendingAudioTier });
      const t1 = stepMany(core.createTierLadderState("auto"), [1_000, 2_000, 3_000], false);
      const t2Def = stepMany(t1, [18_000, 19_000, 20_000], true);
      const t2Com = core.evaluateDeviceTierStep(t2Def, healthy, 21_000, false);
      const t3Def = stepMany(t2Com, [36_000, 37_000, 38_000], true);
      const t3Com = core.evaluateDeviceTierStep(t3Def, healthy, 39_000, false);
      return { t1: snap(t1), t2Deferred: snap(t2Def), t2Committed: snap(t2Com), t3Deferred: snap(t3Def), t3Committed: snap(t3Com) };
    }

    return { audio: runAudioSmoke(), playback: runStallAndReconnect(), tiering: runTierLadder() };
  }, CORE_URL);

  expect(cleanResult.audio.ok).toBe(true);
  if (browserName === "chromium") expect(cleanResult.audio.supported).toBe(true);
  expect(cleanResult.playback).toEqual({
    playingStatus: "playing", stalledStatus: "stalled", reconnectingStatus: "reconnecting",
    reconnectDelayMs: 1_125, recoveredStatus: "playing", recoveredAttempt: 0,
  });
  expect(cleanResult.tiering).toEqual({
    t1: { audio: "visual_trim", visual: "visual_trim", pending: null },
    t2Deferred: { audio: "visual_trim", visual: "lightweight_crossfade", pending: "lightweight_crossfade" },
    t2Committed: { audio: "lightweight_crossfade", visual: "lightweight_crossfade", pending: null },
    t3Deferred: { audio: "lightweight_crossfade", visual: "minimal", pending: "minimal" },
    t3Committed: { audio: "minimal", visual: "minimal", pending: null },
  });
  expect(pageErrors).toEqual([]);
});

test("browser drift servo policies (webkit & firefox) and Studio TalkDetector + GainNode updates", async ({ browserName, page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");

  const result = await page.evaluate(async (coreUrl) => {
    const core = (await import(/* @vite-ignore */ coreUrl)) as CoreModule;
    const startUtc = 1_700_000_000_000;
    const item = { channelId: "default", itemId: "track-item", trackId: "track-99", mediaUrl: "/media/track-99.opus", startUtcMs: startUtc, durationMs: 120_000, trimStartMs: 0, cueInMs: 0, cueOutMs: 120_000, integratedLufs: -14, isJingle: false };
    const deck = { deckId: "A" as const, itemId: "track-item", trackId: "track-99", mediaUrl: "/media/track-99.opus", loadedAtMonoMs: 10_000, lastSeekAtMonoMs: null as number | null, lastProgressAtMonoMs: 10_100, mediaPositionMs: 25_000, durationMs: 120_000, gain: 1, playbackRate: 1, ready: true, playing: true };
    const evalDrift = (engineProfile: "webkit" | "firefox", mediaPositionMs: number, nowMonoMs: number, lastSeekAtMonoMs: number | null = null) =>
      core.evaluatePlaybackDrift({ engineProfile, item, deck: { ...deck, mediaPositionMs, lastSeekAtMonoMs }, serverNowUtcMs: startUtc + 30_000, nowMonoMs });

    let talk = core.evaluateTalkDetector(core.createTalkDetectorState(), -18, 1_000);
    const attackPhase = talk.phase;
    talk = core.evaluateTalkDetector(talk, -18, 1_070);
    const talkingSnap = { phase: talk.phase, isDucked: talk.isDucked, gain: talk.bedGainLinear };
    talk = core.evaluateTalkDetector(talk, -55, 1_200);
    const holdSnap = { phase: talk.phase, isDucked: talk.isDucked, gain: talk.bedGainLinear };
    talk = core.evaluateTalkDetector(talk, -55, 1_720);
    const releasePhase = talk.phase;
    const recoveredTalk = core.evaluateTalkDetector(talk, -55, 2_200);
    const [xfadeMid, xfadeRight] = [core.computeCrossfaderGains(0, "equal_power"), core.computeCrossfaderGains(1, "linear")];

    let audioParamsSupported = false;
    let audioParamsOk = [talkingSnap.gain, recoveredTalk.bedGainLinear, xfadeMid.deckAGain, xfadeMid.deckBGain].every((g) => Number.isFinite(g) && g >= 0 && g <= 1);
    if (typeof window.AudioContext === "function") {
      audioParamsSupported = true;
      const audioCtx = new window.AudioContext();
      try {
        const [bedGain, deckAGain, deckBGain] = [audioCtx.createGain(), audioCtx.createGain(), audioCtx.createGain()];
        const t = audioCtx.currentTime;
        bedGain.gain.setValueAtTime(talkingSnap.gain, t);
        bedGain.gain.linearRampToValueAtTime(recoveredTalk.bedGainLinear, t + 0.45);
        deckAGain.gain.setValueAtTime(xfadeMid.deckAGain, t);
        deckBGain.gain.setValueAtTime(xfadeMid.deckBGain, t);
        audioParamsOk = [bedGain.gain.value, deckAGain.gain.value, deckBGain.gain.value].every((g) => Number.isFinite(g) && g >= 0 && g <= 1);
      } finally { if (audioCtx.state !== "closed") await audioCtx.close(); }
    }

    return {
      webkitSettleDefer: evalDrift("webkit", 25_000, 10_500), webkitSeekAfterSettle: evalDrift("webkit", 25_000, 12_000),
      webkitCooldownDefer: evalDrift("webkit", 25_000, 13_000, 12_000),
      firefoxHalfStep: evalDrift("firefox", 29_700, 12_000), firefoxFullStep: evalDrift("firefox", 29_100, 12_000),
      firefoxNegativeStep: evalDrift("firefox", 30_900, 12_000),
      talk: { attackPhase, talkingSnap, holdSnap, releasePhase, recoveredPhase: recoveredTalk.phase, recoveredGain: recoveredTalk.bedGainLinear },
      xfadeMid, xfadeRight, audioParamsSupported, audioParamsOk,
    };
  }, CORE_URL);

  expect(result.webkitSettleDefer).toMatchObject({ kind: "defer_seek", reason: "settling_after_load", retryAfterMs: 1_000 });
  expect(result.webkitSeekAfterSettle).toMatchObject({ kind: "seek", positionMs: 30_000 });
  expect(result.webkitCooldownDefer).toMatchObject({ kind: "defer_seek", reason: "seek_cooldown", retryAfterMs: 2_000 });
  expect(result.firefoxHalfStep).toMatchObject({ kind: "rate_nudge", playbackRate: 1.0075 });
  expect(result.firefoxFullStep).toMatchObject({ kind: "rate_nudge", playbackRate: 1.015 });
  expect(result.firefoxNegativeStep).toMatchObject({ kind: "rate_nudge", playbackRate: 0.985 });
  expect(result.talk).toEqual({
    attackPhase: "attack", talkingSnap: { phase: "talking", isDucked: true, gain: 0.25 },
    holdSnap: { phase: "hold", isDucked: true, gain: 0.25 }, releasePhase: "release",
    recoveredPhase: "idle", recoveredGain: 1,
  });
  expect(result.xfadeMid.deckAGain).toBeCloseTo(Math.SQRT1_2, 6);
  expect(result.xfadeMid.deckBGain).toBeCloseTo(Math.SQRT1_2, 6);
  expect(result.xfadeRight).toEqual({ deckAGain: 0, deckBGain: 1 });
  expect(result.audioParamsOk).toBe(true);
  if (browserName === "chromium") expect(result.audioParamsSupported).toBe(true);
  expect(pageErrors).toEqual([]);
});

test("real HTMLAudioElement WAV Blob playback feeds currentTime into evaluatePlaybackDrift", async ({ browserName, page }) => {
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

      const rawDurationMs = Number.isFinite(audio.duration) ? Math.round(audio.duration * 1_000) : 0;
      const durationMs = rawDurationMs > 0 ? rawDurationMs : 1_000;
      const mediaPositionMs = Number.isFinite(audio.currentTime) ? Math.round(audio.currentTime * 1_000) : 0;
      const startUtc = 1_700_000_000_000;
      const item = { channelId: "default", itemId: "wav-1", trackId: "wav-tr", mediaUrl: blobUrl, startUtcMs: startUtc, durationMs, trimStartMs: 0, cueInMs: 0, cueOutMs: durationMs, integratedLufs: -14, isJingle: false };
      const deck = { deckId: "A" as const, itemId: "wav-1", trackId: "wav-tr", mediaUrl: blobUrl, loadedAtMonoMs: 1_000, lastSeekAtMonoMs: null, lastProgressAtMonoMs: 1_100, mediaPositionMs, durationMs, gain: 1, playbackRate: 1, ready: metadataLoaded, playing: metadataLoaded };
      return {
        isAudioEl: audio instanceof HTMLAudioElement, isBlobUrl: blobUrl.startsWith("blob:"),
        metadataLoaded, loadErrorCode, playBlocked,
        durationValid: metadataLoaded ? rawDurationMs >= 900 : loadErrorCode === 4,
        currentTimeValid: Number.isFinite(audio.currentTime) && mediaPositionMs >= 0,
        inSyncKind: core.evaluatePlaybackDrift({ engineProfile: "standard", item, deck, serverNowUtcMs: startUtc + mediaPositionMs, nowMonoMs: 4_000 }).kind,
        aheadKind: core.evaluatePlaybackDrift({ engineProfile: "standard", item, deck, serverNowUtcMs: startUtc + mediaPositionMs + 400, nowMonoMs: 4_000 }).kind,
      };
    } finally { audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(blobUrl); }
  }, CORE_URL);

  if (browserName === "chromium") expect(mediaResult.metadataLoaded).toBe(true);
  expect(mediaResult).toMatchObject({
    isAudioEl: true, isBlobUrl: true, durationValid: true, currentTimeValid: true, inSyncKind: "noop", aheadKind: "rate_nudge",
  });
  expect(pageErrors).toEqual([]);
});
