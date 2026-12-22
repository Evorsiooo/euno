import { describe, expect, it, vi } from "vitest";
import {
  BaseTrackSelector,
  computeVoiceLevellerParams,
  createStudioCommandLog,
  createTalkDetectorState,
  DEFAULT_DRIFT_SERVO_CONFIG,
  DEFAULT_PLAYBACK_CONFIG,
  DEFAULT_TIER_LADDER_CONFIG,
  evaluatePlaybackDrift,
  evaluateTalkDetector,
  mediaMs,
  parseStudioCommand,
  planAutomixTransition,
  resolvePlaybackConfig,
  ServerClockTracker,
  getTierCapabilities,
  type PreparedTrackCueMeta,
  type TrackCandidate,
} from "../../core";
import { createEunoClient } from "../../packages/client/src";
import { SETTINGS_GROUPS } from "../../platform/settings";

const meta = (over: Partial<PreparedTrackCueMeta>): PreparedTrackCueMeta => ({
  trackId: "t", durationMs: 120_000, bpm: 124, beatOffsetMs: 0, cueInMs: 1_000, cueOutMs: 118_000, introEndMs: 10_000,
  outroStartMs: 108_000, integratedLufs: -14, truePeakDb: -30, allowLoopMix: false, isJingle: false, ...over,
});

describe("stored settings feed the core without changing its seeds", () => {
  it("playback, drift servo and tier settings are accepted as they are by the core", () => {
    expect(resolvePlaybackConfig({ ...SETTINGS_GROUPS.playback.defaults })).toMatchObject(SETTINGS_GROUPS.playback.defaults);
    expect(resolvePlaybackConfig({ ...SETTINGS_GROUPS.playback.defaults, preloadLeadMs: 5_000 }).preloadLeadMs).toBe(5_000);
    expect(SETTINGS_GROUPS.driftServo.defaults).toEqual(DEFAULT_DRIFT_SERVO_CONFIG);
    expect(SETTINGS_GROUPS.deviceTiers.defaults).toMatchObject(DEFAULT_TIER_LADDER_CONFIG);
    expect(resolvePlaybackConfig({}).preloadLeadMs).toBe(DEFAULT_PLAYBACK_CONFIG.preloadLeadMs);
  });

  it("drift servo: a saved dead band and hard-seek point change the correction", () => {
    const run = (config: object) =>
      evaluatePlaybackDrift(
        { engineProfile: "standard", expectedPositionMs: mediaMs(10_500), actualPositionMs: mediaMs(10_560), playbackRate: 1, sinceLoadMs: 5_000, sinceSeekMs: null },
        config,
      ).kind;
    expect(run(SETTINGS_GROUPS.driftServo.defaults)).toBe("rate_nudge");
    expect(run({ ...SETTINGS_GROUPS.driftServo.defaults, deadbandMs: 100 })).toBe("noop");
    expect(run({ ...SETTINGS_GROUPS.driftServo.defaults, hardSeekThresholdMs: 50 })).toBe("seek");
  });

  it("transitions: the tempo range and loudness limits come from the settings", () => {
    const plan = (extra: object) => planAutomixTransition({ outgoing: meta({ bpm: 100, trackId: "a" }), incoming: meta({ bpm: 110, trackId: "b", integratedLufs: -30 }), tierCapabilities: getTierCapabilities("full"), ...extra });
    expect(plan({}).isBeatmatched).toBe(false);
    expect(plan({ minTempoRatio: 0.9 }).isBeatmatched).toBe(true);
    expect(plan({ minTempoRatio: 0.9, maxTempoRatio: 1.1 }).isBeatmatched).toBe(true);
    expect(plan({ minTempoRatio: 0.95 }).isBeatmatched).toBe(false);
    const { transitions, loudness } = SETTINGS_GROUPS;
    expect(plan({ ...transitions.defaults, crossfadeMs: transitions.defaults.crossfadeMs }).crossfadeMs).toBe(4_000);
    expect(plan({ defaultCrossfadeMs: 2_000 }).crossfadeMs).toBe(2_000);
    const boosted = plan({ loudnessLimits: { maxBoostDb: loudness.defaults.maxBoostDb } }).incomingGainLinear;
    const capped = plan({ loudnessLimits: { maxBoostDb: 3 } }).incomingGainLinear;
    expect(capped).toBeLessThan(boosted);
    expect(capped).toBeCloseTo(10 ** (3 / 20), 10);
  });

  it("voice bed: talk detector thresholds and leveller shape follow the settings", () => {
    const { voiceBed } = SETTINGS_GROUPS;
    const level = (cfg: Partial<typeof voiceBed.defaults>) => {
      const state = createTalkDetectorState({ ...voiceBed.defaults, ...cfg });
      return evaluateTalkDetector(state, -35, 1_000).phase;
    };
    expect(level({})).toBe("idle");
    expect(level({ openThresholdDb: -40, closeThresholdDb: -50 })).not.toBe("idle");
    const shaped = computeVoiceLevellerParams({ ...voiceBed.defaults, kneeDb: 6, ratio: 2, attackSec: 0.01, releaseSec: 0.3 });
    expect(shaped).toMatchObject({ kneeDb: 6, ratio: 2, attackSec: 0.01, releaseSec: 0.3 });
    expect(computeVoiceLevellerParams({})).toMatchObject({ kneeDb: 12, ratio: 4, attackSec: 0.005, releaseSec: 0.18 });
    expect(computeVoiceLevellerParams({ maxMakeupGainDb: 2, ceilingDb: -3, estimatedInputRmsDb: -40 })).toMatchObject({ makeupGainDb: 2, limiterThresholdDb: -3 });
  });

  it("track selection: the weights change the flow score and the pick", () => {
    const track = (id: string, over: Partial<TrackCandidate> = {}): TrackCandidate =>
      ({ trackId: id, playlistId: "p", durationMs: 100_000, bpm: 120, energy: 0.5, camelotKey: "8A", weight: 1, isJingle: false, isPlayable: true, artistId: id, albumId: id, ...over }) as TrackCandidate;
    const current = track("cur");
    const near = track("near", { camelotKey: "9A" });
    const ctx = { candidates: [near], currentTrack: current, history: [], playlists: [], nowUtcMs: 1_700_000_000_000, nonJinglePlayCount: 0, separation: { trackWindowMs: 0, artistWindowMs: 0, albumWindowMs: 0 }, seed: 1 } as never;
    const base = new BaseTrackSelector().selectNextTrack(ctx);
    const tuned = new BaseTrackSelector({ keyCloseScore: 0.1, energyGapFactor: 0, bpmRatioSpan: 100 }).selectNextTrack(ctx);
    expect(base?.flowScore).toBeGreaterThan(tuned?.flowScore ?? 1);
    expect(new BaseTrackSelector({ flowNeutral: 0.9 }).selectNextTrack({ ...(ctx as object), currentTrack: null } as never)?.flowScore).toBe(0.9);
  });

  it("studio protocol: text and id limits come from the settings", () => {
    const cmd = (title: string, channelId = "ch") => ({ version: 1, channelId, sessionId: "s", seq: 1, sentAtUtcMs: 1, actorId: "a", type: "broadcast.start", payload: { mode: "dj_desk", title } });
    expect(parseStudioCommand(cmd("x".repeat(201))).ok).toBe(false);
    expect(parseStudioCommand(cmd("x".repeat(201)), { maxTextLength: 300 }).ok).toBe(true);
    expect(parseStudioCommand(cmd("x".repeat(51)), { maxTextLength: 50 }).ok).toBe(false);
    expect(parseStudioCommand(cmd("t", "c".repeat(129))).ok).toBe(false);
    expect(parseStudioCommand(cmd("t", "c".repeat(129)), { maxIdLength: 200 }).ok).toBe(true);
    expect(createStudioCommandLog("c", "s", SETTINGS_GROUPS.studioProtocol.defaults.logMaxEntries).maxEntries).toBe(256);
    expect(createStudioCommandLog("c", "s", 10).maxEntries).toBe(10);
  });

  it("clocks: stale time, round trip limit and history size come from the settings", () => {
    const { clocks } = SETTINGS_GROUPS;
    const tracker = new ServerClockTracker({ staleAfterMs: clocks.defaults.outputStaleAfterMs, maxAcceptableRttMs: 100, maxHistorySize: 2 });
    expect(tracker.maxAcceptableRttMs).toBe(100);
    expect(new ServerClockTracker({}).maxAcceptableRttMs).toBe(clocks.defaults.outputMaxRttMs);
  });
});

describe("@euno/client options", () => {
  const fetchOk = (body: unknown): typeof fetch => async () => Response.json(body);

  it("reads the station settings and rejects a malformed answer", async () => {
    const client = createEunoClient({ baseUrl: "http://x", fetchImpl: fetchOk({ ok: true, settings: { playback: { preloadLeadMs: 1 } } }) });
    expect((await client.getStationSettings()).settings["playback"]).toEqual({ preloadLeadMs: 1 });
    await expect(createEunoClient({ baseUrl: "http://x", fetchImpl: fetchOk({ ok: true }) }).getStationSettings()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("timeout floor, default pings and slowest accepted ping follow the options", async () => {
    vi.useFakeTimers();
    try {
      const hang: typeof fetch = (_i, init) => new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("a"))));
      const slow = createEunoClient({ baseUrl: "http://x", fetchImpl: hang, timeoutMs: 10, minTimeoutMs: 2_000 });
      const pending = slow.getHealth().catch((e: { message: string }) => e.message);
      await vi.advanceTimersByTimeAsync(1_999);
      let settled = false;
      void pending.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(await pending).toContain("2000ms");
    } finally {
      vi.useRealTimers();
    }
    let calls = 0;
    const counting: typeof fetch = async () => { calls += 1; return Response.json({ ok: true, channelId: "default", serverTimeUtcMs: Date.now() }); };
    await createEunoClient({ baseUrl: "http://x", fetchImpl: counting, clockSamples: 5 }).syncClock();
    expect(calls).toBe(5);
    await createEunoClient({ baseUrl: "http://x", fetchImpl: counting, clockSamples: 5 }).syncClock(2);
    expect(calls).toBe(7);
    const slowPing: typeof fetch = async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return Response.json({ ok: true, channelId: "default", serverTimeUtcMs: Date.now() });
    };
    expect(await createEunoClient({ baseUrl: "http://x", fetchImpl: slowPing, maxClockRttMs: 1 }).syncClock(1)).toBeNull();
    expect(await createEunoClient({ baseUrl: "http://x", fetchImpl: slowPing, maxClockRttMs: 5_000 }).syncClock(1)).not.toBeNull();
  });
});
