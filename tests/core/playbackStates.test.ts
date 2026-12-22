import { describe, expect, it } from "vitest";
import { getTierCapabilities, mediaMs, monoMs, utcMs, type PlaybackCommand, type PlaybackMachineConfig } from "../../core";
import { makeItem, SERVER_OFFSET_MS } from "./support/playbackSim";
import { Rig } from "./support/rig";

const t = monoMs;
const FAR: PlaybackMachineConfig = { suspendGapMs: 1e9, driftCheckIntervalMs: 1e9, clockStaleAfterMs: 1e9, stallThresholdMs: 1e9, loadTimeoutMs: 1e9, timelineRefreshLeadMs: 0, preloadLeadMs: 0 };

function playing(config: PlaybackMachineConfig = FAR, items = [makeItem("t1", 0, 600_000)]): Rig {
  const rig = new Rig(config);
  rig.start(items);
  rig.ready("A", 1_200);
  return rig;
}

const gen = (rig: Rig, deck: "A" | "B"): number => rig.state.decks[deck].slot?.generation ?? -1;
const of = <T extends PlaybackCommand["type"]>(cmds: readonly PlaybackCommand[], type: T) => cmds.filter((c): c is Extract<PlaybackCommand, { type: T }> => c.type === type);

describe("handlers record intent and observations", () => {
  it("asks for audio unlock on every press until the browser answers", () => {
    const rig = new Rig(FAR);
    rig.send({ type: "user_play", now: t(10) });
    expect(rig.state.audio).toBe("unlocking");
    expect(of(rig.all, "unlock_audio")).toHaveLength(1);
    rig.send({ type: "user_play", now: t(20) });
    expect(of(rig.all, "unlock_audio")).toHaveLength(2);
    rig.send({ type: "audio_unlocked", now: t(30) });
    expect(rig.state.audio).toBe("ready");
    rig.send({ type: "user_play", now: t(40) });
    expect(of(rig.all, "unlock_audio")).toHaveLength(2);
    expect(rig.state.intent).toEqual({ wantsPlay: true, afkPaused: false });
  });

  it("resets the failure count on play and leaves the failed state", () => {
    const rig = new Rig({ ...FAR, maxReconnectAttempts: 0 });
    rig.start([makeItem("t1", 0, 600_000)]);
    rig.send({ type: "deck_error", now: t(2_000), deck: "A", generation: gen(rig, "A"), code: "network", randomUnit: 0.5 });
    expect(rig.state.transport).toEqual({ kind: "failed", code: "network" });
    rig.send({ type: "user_play", now: t(3_000) });
    expect(rig.state.retryStreak).toBe(0);
    expect(rig.state.transport.kind).toBe("loading");
  });

  it("interrupted audio stops decks and needs a new unlock", () => {
    const rig = playing();
    rig.send({ type: "audio_interrupted", now: t(2_000) });
    expect(rig.state.audio).toBe("interrupted");
    expect(rig.state.transport).toEqual({ kind: "idle" });
    expect(of(rig.last?.commands ?? [], "release_deck")).toHaveLength(1);
    rig.send({ type: "user_play", now: t(3_000) });
    expect(rig.state.audio).toBe("unlocking");
  });

  it("records the clock from clock_synced and from timeline_loaded", () => {
    const rig = new Rig(FAR);
    rig.send({ type: "clock_synced", now: t(500), serverNowUtcMs: utcMs(777) });
    expect(rig.state.clock).toEqual({ utc: 777, atMono: 500 });
    expect(rig.state.lastClockResyncMono).toBe(500);
    rig.send({ type: "timeline_loaded", now: t(900), items: [], serverNowUtcMs: utcMs(888) });
    expect(rig.state.clock).toEqual({ utc: 888, atMono: 900 });
    expect(rig.state.lastRefreshMono).toBe(900);
    expect(rig.state.lastClockResyncMono).toBe(900);
  });

  it("stores position reports, counts only changes as progress, and clears the failure count when healthy", () => {
    const rig = playing();
    const g = gen(rig, "A");
    rig.send({ type: "deck_progress", now: t(1_500), deck: "A", generation: g, mediaMs: mediaMs(300) });
    expect(rig.state.decks.A.position).toEqual({ mediaMs: 300, atMono: 1_500 });
    expect(rig.state.decks.A.lastAdvanceAtMono).toBe(1_500);
    rig.send({ type: "deck_progress", now: t(1_800), deck: "A", generation: g, mediaMs: mediaMs(300) });
    expect(rig.state.decks.A.position?.atMono).toBe(1_800);
    expect(rig.state.decks.A.lastAdvanceAtMono).toBe(1_500);
    rig.send({ type: "deck_progress", now: t(1_900), deck: "A", generation: g + 5, mediaMs: mediaMs(999) });
    expect(rig.state.decks.A.position?.mediaMs).toBe(300);
  });

  it("clears the failure streak only for an advancing active deck", () => {
    const rig = playing();
    rig.send({ type: "deck_error", now: t(2_000), deck: "A", generation: gen(rig, "A"), code: "network", randomUnit: 0.5 });
    expect(rig.state.retryStreak).toBe(1);
    rig.send({ type: "wake", now: t(3_000), randomUnit: 0.5 });
    rig.ready("A", 3_100);
    expect(rig.state.retryStreak).toBe(1);
    const g = gen(rig, "A");
    const at = (now: number, media: number): void => void rig.send({ type: "deck_progress", now: t(now), deck: "A", generation: g, mediaMs: mediaMs(media) });
    at(3_200, 10);
    at(3_450, 260);
    // One tick of movement is not a recovery.
    expect(rig.state.retryStreak).toBe(1);
    for (let ms = 4_000; ms <= 9_000; ms += 1_000) at(ms, ms);
    expect(rig.state.retryStreak).toBe(0);
  });

  it("ignores ready for an old load and marks the right one ready", () => {
    const rig = new Rig(FAR);
    rig.start([makeItem("t1", 0, 600_000)]);
    const g = gen(rig, "A");
    rig.send({ type: "deck_ready", now: t(1_100), deck: "A", generation: g - 1, durationMs: 5 });
    expect(rig.state.decks.A.ready).toBe(false);
    rig.send({ type: "deck_ready", now: t(1_100), deck: "A", generation: g, durationMs: 5 });
    expect(rig.state.decks.A.ready).toBe(true);
  });

  it("only treats a system pause on the playing deck as a listener pause", () => {
    const rig = playing({ ...FAR, preloadLeadMs: 1e9 }, [makeItem("t1", 0, 600_000), makeItem("t2", 500_000, 600_000)]);
    rig.send({ type: "deck_paused", now: t(2_000), deck: "B", generation: gen(rig, "B") });
    expect(rig.state.intent.wantsPlay).toBe(true);
    rig.send({ type: "deck_paused", now: t(2_100), deck: "A", generation: gen(rig, "A") - 1 });
    expect(rig.state.intent.wantsPlay).toBe(true);
    rig.send({ type: "deck_paused", now: t(2_200), deck: "A", generation: gen(rig, "A") });
    expect(rig.state.intent.wantsPlay).toBe(false);
    expect(rig.state.transport).toEqual({ kind: "idle" });
  });

  it("handles live start and end, idle pause and resume, tier changes and wake random numbers", () => {
    const rig = playing();
    rig.send({ type: "live_start", now: t(2_000) });
    expect(rig.state.source).toBe("live");
    expect(rig.state.transport).toEqual({ kind: "idle" });
    rig.send({ type: "live_end", now: t(5_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 5_000) });
    expect(rig.state.source).toBe("auto-dj");
    expect(rig.state.clock).toEqual({ utc: SERVER_OFFSET_MS + 5_000, atMono: 5_000 });
    expect(of(rig.last?.commands ?? [], "request_timeline_refresh").map((c) => c.reason)).toEqual(["wake_resync"]);
    expect(rig.state.refreshDueMono).toBeNull();
    rig.send({ type: "afk_pause", now: t(6_000) });
    expect(rig.state.intent.afkPaused).toBe(true);
    expect(rig.state.transport).toEqual({ kind: "idle" });
    rig.send({ type: "afk_resume", now: t(7_000) });
    expect(rig.state.intent.afkPaused).toBe(false);
    rig.send({ type: "tier_changed", now: t(8_000), tier: getTierCapabilities("minimal") });
    expect(rig.state.tier.crossfadeMode).toBe("hard_cut");
    rig.send({ type: "wake", now: t(9_000), randomUnit: 0.25 });
    expect(rig.state.randomUnit).toBe(0.25);
  });

  it("spreads wake refreshes, keeps an earlier one, and always resyncs the clock", () => {
    const rig = new Rig({ ...FAR, refreshJitterMaxMs: 4_000 });
    rig.send({ type: "user_play", now: t(50) });
    rig.send({ type: "audio_unlocked", now: t(50) });
    rig.send({ type: "woke", now: t(100), randomUnit: 0.5 });
    expect(rig.state.refreshDueMono).toBe(2_100);
    expect(rig.state.lastClockResyncMono).toBe(100);
    expect(rig.state.randomUnit).toBe(0.5);
    expect(of(rig.last?.commands ?? [], "resync_clock")).toEqual([{ type: "resync_clock", reason: "wake" }]);
    rig.send({ type: "woke", now: t(200), randomUnit: 0.9 });
    expect(rig.state.refreshDueMono).toBe(2_100);
    const flushed = rig.send({ type: "wake", now: t(2_100), randomUnit: 0.5 });
    expect(of(flushed.commands, "request_timeline_refresh")).toEqual([{ type: "request_timeline_refresh", channelId: "ch-1", reason: "wake_resync" }]);
    expect(rig.state.refreshDueMono).toBeNull();
    expect(rig.state.lastRefreshMono).toBe(2_100);
  });

  it("does nothing on wake while the listener is not playing", () => {
    const rig = new Rig(FAR);
    const result = rig.send({ type: "woke", now: t(100), randomUnit: 0.5 });
    expect(result.commands).toEqual([]);
    expect(rig.state.refreshDueMono).toBeNull();
  });

  it("does not repeat suspend requests inside the cooldown", () => {
    const rig = playing({ ...FAR, suspendGapMs: 5_000, stallThresholdMs: 1e9, timelineRefreshCooldownMs: 30_000 });
    const first = rig.send({ type: "wake", now: t(40_000), randomUnit: 0.5 });
    expect(of(first.commands, "resync_clock")).toHaveLength(1);
    const second = rig.send({ type: "wake", now: t(50_000), randomUnit: 0.5 });
    expect(of(second.commands, "resync_clock")).toHaveLength(0);
    expect(rig.state.refreshDueMono).toBeNull();
  });

  it("does not send a held-back refresh early", () => {
    const rig = new Rig(FAR);
    rig.send({ type: "woke", now: t(100), randomUnit: 1 });
    expect(of(rig.send({ type: "wake", now: t(3_099), randomUnit: 0.5 }).commands, "request_timeline_refresh")).toHaveLength(0);
  });
});

describe("housekeeping", () => {
  it("rate-limits timeline requests at the cooldown boundary", () => {
    const rig = new Rig({ ...FAR, timelineRefreshCooldownMs: 5_000 });
    rig.send({ type: "user_play", now: t(0) });
    rig.send({ type: "audio_unlocked", now: t(0) });
    rig.send({ type: "clock_synced", now: t(100), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 100) });
    expect(of(rig.all, "request_timeline_refresh")).toHaveLength(1);
    rig.send({ type: "wake", now: t(5_099), randomUnit: 0.5 });
    expect(of(rig.all, "request_timeline_refresh")).toHaveLength(1);
    rig.send({ type: "wake", now: t(5_100), randomUnit: 0.5 });
    expect(of(rig.all, "request_timeline_refresh")).toHaveLength(2);
  });

  it("asks for a clock when it has none, and again when the reading goes stale", () => {
    const rig = new Rig({ ...FAR, clockStaleAfterMs: 10_000, timelineRefreshCooldownMs: 3_000 });
    rig.send({ type: "user_play", now: t(0) });
    rig.send({ type: "audio_unlocked", now: t(0) });
    expect(of(rig.all, "resync_clock")).toEqual([{ type: "resync_clock", reason: "stale" }]);
    rig.send({ type: "wake", now: t(2_999), randomUnit: 0.5 });
    expect(of(rig.all, "resync_clock")).toHaveLength(1);
    rig.send({ type: "wake", now: t(3_000), randomUnit: 0.5 });
    expect(of(rig.all, "resync_clock")).toHaveLength(2);
    rig.send({ type: "clock_synced", now: t(4_000), serverNowUtcMs: utcMs(SERVER_OFFSET_MS + 4_000) });
    rig.send({ type: "wake", now: t(13_999), randomUnit: 0.5 });
    expect(of(rig.all, "resync_clock")).toHaveLength(2);
    rig.send({ type: "wake", now: t(14_000), randomUnit: 0.5 });
    expect(of(rig.all, "resync_clock")).toHaveLength(3);
    rig.send({ type: "wake", now: t(14_500), randomUnit: 0.5 });
    expect(of(rig.all, "resync_clock")).toHaveLength(3);
  });

  it("treats a long gap between runs as a suspended page", () => {
    const rig = playing({ ...FAR, suspendGapMs: 5_000, stallThresholdMs: 3_000 });
    const quiet = rig.send({ type: "wake", now: t(6_200), randomUnit: 0.5 });
    expect(of(quiet.commands, "resync_clock")).toHaveLength(0);
    expect(rig.state.transport.kind).toBe("recovering");
    const live = playing({ ...FAR, suspendGapMs: 5_000, stallThresholdMs: 6_000, timelineRefreshCooldownMs: 1_000 });
    const result = live.send({ type: "wake", now: t(6_201), randomUnit: 0.5 });
    expect(of(result.commands, "resync_clock")).toEqual([{ type: "resync_clock", reason: "suspend_gap" }]);
    expect(live.state.decks.A.lastAdvanceAtMono).toBe(6_201);
    expect(live.state.transport.kind).toBe("playing");
    expect(live.state.lastClockResyncMono).toBe(6_201);
    expect(of(result.commands, "request_timeline_refresh").map((c) => c.reason)).toEqual(["wake_resync"]);
    expect(live.state.lastRunMono).toBe(6_201);
  });
});
