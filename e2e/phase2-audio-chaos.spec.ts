import { expect, test } from "@playwright/test";
import type * as CoreModuleNs from "../core/index";
import type * as ClientModuleNs from "../packages/client/src/index";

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

test("tier step-down hysteresis in a real browser", async ({ browserName, page }) => {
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

    return { audio: runAudioSmoke(), tiering: runTierLadder() };
  }, CORE_URL);

  expect(cleanResult.audio.ok).toBe(true);
  if (browserName === "chromium") expect(cleanResult.audio.supported).toBe(true);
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
    // Expected 30 000 ms into the item; `actual` and the deck ages are what the host would report.
    const evalDrift = (engineProfile: "webkit" | "firefox", actualPositionMs: number, sinceLoadMs: number, sinceSeekMs: number | null = null) =>
      core.evaluatePlaybackDrift({ engineProfile, expectedPositionMs: core.mediaMs(30_000), actualPositionMs: core.mediaMs(actualPositionMs), playbackRate: 1, sinceLoadMs, sinceSeekMs });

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
      webkitSettleDefer: evalDrift("webkit", 25_000, 500), webkitSeekAfterSettle: evalDrift("webkit", 25_000, 2_000),
      webkitCooldownDefer: evalDrift("webkit", 25_000, 3_000, 1_000),
      firefoxHalfStep: evalDrift("firefox", 29_700, 2_000), firefoxFullStep: evalDrift("firefox", 29_100, 2_000),
      firefoxNegativeStep: evalDrift("firefox", 30_900, 2_000),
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
