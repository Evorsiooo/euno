import { describe, expect, it } from "vitest";
import { derivePlaybackStatus, mediaMs, monoMs, parseScheduledTimeline, utcMs, type PlaybackCommand, type PlaybackMachineConfig } from "../../core";
import { makeItem, Sim, SERVER_OFFSET_MS } from "./support/playbackSim";
import { Rig } from "./support/rig";

const FAR: PlaybackMachineConfig = { suspendGapMs: 1e9, driftCheckIntervalMs: 1e9, clockStaleAfterMs: 1e9, stallThresholdMs: 1e9, loadTimeoutMs: 1e9, timelineRefreshLeadMs: 0, preloadLeadMs: 0 };

function commandsOf<T extends PlaybackCommand["type"]>(sim: Sim, type: T): Extract<PlaybackCommand, { type: T }>[] {
  return sim.commands.filter((c): c is Extract<PlaybackCommand, { type: T }> => c.type === type);
}

function status(sim: Sim) {
  return derivePlaybackStatus(sim.state, monoMs(sim.now));
}

const twoTracks = () => [makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000)];

describe("playback machine: stale and failing decks", () => {
  it("ignores events from an older load of the same item", () => {
    const sim = new Sim();
    sim.timeline = twoTracks();
    sim.start();
    sim.run(5_000);
    const generation = sim.state.decks.A.slot?.generation ?? 0;
    const before = sim.state;
    sim.send((now) => ({ type: "deck_error", now, deck: "A", generation: generation - 1, code: "network", randomUnit: 0.5 }));
    expect(sim.state.transport).toEqual(before.transport);
    expect(status(sim)).toBe("playing");
  });

  it("does not let a failing standby deck touch the audible one, and stops retrying after the limit", () => {
    const sim = new Sim({ failUrls: new Set(["https://cdn.example/t2.opus"]) });
    sim.timeline = twoTracks();
    sim.start();
    sim.run(59_000);
    const loadsOfNext = commandsOf(sim, "load_deck").filter((c) => c.item.itemId === "t2");
    expect(loadsOfNext).toHaveLength(2);
    // Track 1 kept playing the whole time.
    expect(sim.silentMs(4_000, 59_000)).toBe(0);
    expect(status(sim)).toBe("playing");
  });

  it("recovers from a stall with backoff, then gives up after the limit and shows a generic status", () => {
    const sim = new Sim({ config: { maxReconnectAttempts: 2, stallThresholdMs: 3_000 } });
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(3_000);
    expect(status(sim)).toBe("playing");
    sim.mediaEvents = false;
    sim.run(6_500);
    expect(status(sim)).toBe("recovering");
    const retryAt = sim.state.transport.kind === "recovering" ? sim.state.transport.retryAtMono : 0;
    expect(retryAt).toBeGreaterThan(sim.now);
    sim.run(100_000);
    expect(status(sim)).toBe("failed");
    expect(commandsOf(sim, "load_deck").length).toBeLessThanOrEqual(4);
  });

  it("a recovered deck that advances clears the failure count", () => {
    const sim = new Sim({ config: { stallThresholdMs: 3_000 } });
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.mediaEvents = false;
    sim.run(8_000);
    expect(sim.state.retryStreak).toBe(1);
    sim.mediaEvents = true;
    sim.run(20_000);
    expect(status(sim)).toBe("playing");
    expect(sim.state.retryStreak).toBe(0);
  });

  it("counts a seek that lands slightly early as progress, not a stall", () => {
    const sim = new Sim({ config: { stallThresholdMs: 3_000 } });
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(2_000);
    const generation = sim.state.decks.A.slot?.generation ?? 0;
    sim.mediaEvents = false;
    for (let t = 0; t < 8; t += 1) {
      sim.run(sim.now + 1_000);
      sim.send((now) => ({ type: "deck_progress", now, deck: "A", generation, mediaMs: mediaMs(1_000 - (t % 2)) }));
    }
    expect(status(sim)).toBe("playing");
  });

  it("treats a deck paused by the system as a pause for the listener, and resyncs to live on play", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(5_000);
    const generation = sim.state.decks.A.slot?.generation ?? 0;
    sim.send((now) => ({ type: "deck_paused", now, deck: "A", generation }));
    expect(status(sim)).toBe("idle");
    expect(commandsOf(sim, "release_deck").length).toBeGreaterThan(0);
    sim.run(65_000);
    sim.send((now) => ({ type: "user_play", now }));
    sim.run(sim.now + 1_500);
    const last = commandsOf(sim, "play_deck").at(-1);
    expect(last?.positionMs).toBeGreaterThanOrEqual(64_000);
  });

  it("stops everything when the browser takes audio away and needs a gesture to resume", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(3_000);
    sim.send((now) => ({ type: "audio_interrupted", now }));
    expect(status(sim)).toBe("unlocking");
    sim.run(sim.now + 5_000);
    expect(commandsOf(sim, "unlock_audio")).toHaveLength(1);
    sim.send((now) => ({ type: "user_play", now }));
    sim.run(sim.now + 1_000);
    expect(commandsOf(sim, "unlock_audio")).toHaveLength(2);
    expect(status(sim)).toBe("playing");
  });
});

describe("playback machine: a browser that never answers the audio request", () => {
  it("asks again when Play is pressed while the first request is still pending", () => {
    const rig = new Sim();
    rig.timeline = [makeItem("t1", 0, 600_000)];
    rig.ignoreUnlocks = 1;
    rig.start();
    rig.run(5_000);
    expect(status(rig)).toBe("unlocking");
    rig.send((now) => ({ type: "user_play", now }));
    rig.run(rig.now + 1_500);
    expect(commandsOf(rig, "unlock_audio")).toHaveLength(2);
    expect(status(rig)).toBe("playing");
  });
});

describe("playback machine: drift and clock", () => {
  it("does not nudge playback that is perfectly in sync, even with sparse position reports", () => {
    const sim = new Sim({ progressEveryMs: 900 });
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(120_000);
    expect(commandsOf(sim, "set_deck_rate")).toHaveLength(0);
    expect(commandsOf(sim, "seek_deck")).toHaveLength(0);
  });

  it("seeks when playback is far behind and never earlier than the guard allows on WebKit", () => {
    const sim = new Sim({ engineProfile: "webkit" });
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(5_000);
    sim.decks.A.basePosition -= 10_000;
    sim.run(20_000);
    expect(commandsOf(sim, "seek_deck").length).toBeGreaterThanOrEqual(1);
    expect(commandsOf(sim, "seek_deck").length).toBeLessThanOrEqual(3);
  });

  it("forgives stall timers after a suspended page and asks for a fresh clock and timeline", () => {
    const sim = new Sim({ config: { stallThresholdMs: 3_000 } });
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(3_000);
    const before = commandsOf(sim, "resync_clock").length;
    sim.now += 60_000;
    sim.send((now) => ({ type: "wake", now, randomUnit: 0.5 }));
    expect(status(sim)).toBe("playing");
    expect(commandsOf(sim, "resync_clock").length).toBe(before + 1);
  });

  it("spreads refreshes after wake and sends only one, however many wake events come", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(5_000);
    const before = commandsOf(sim, "request_timeline_refresh").length;
    sim.send((now) => ({ type: "woke", now, randomUnit: 0.9 }));
    sim.send((now) => ({ type: "woke", now, randomUnit: 0.1 }));
    expect(commandsOf(sim, "request_timeline_refresh").length).toBe(before);
    expect(sim.state.refreshDueMono).toBe(sim.now + 2_700);
    sim.run(sim.now + 3_500);
    expect(commandsOf(sim, "request_timeline_refresh").length).toBe(before + 1);
  });

  it("waits for a first clock reading before scheduling anything", () => {
    const sim = new Sim();
    sim.send((now) => ({ type: "user_play", now }));
    sim.run(sim.now + 100);
    expect(commandsOf(sim, "load_deck")).toHaveLength(0);
    expect(commandsOf(sim, "resync_clock").length).toBeGreaterThanOrEqual(1);
    sim.send((now) => ({ type: "clock_synced", now, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + sim.now) }));
    expect(status(sim)).toBe("buffering");
  });
});

describe("playback machine: schedule changes, live and idle pause", () => {
  it("restarts on the new item when the schedule is replaced under a playing deck", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(5_000);
    const replaced = parseScheduledTimeline([makeItem("other", 0, 600_000)]).items;
    sim.send((now) => ({ type: "timeline_loaded", now, items: replaced, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + sim.now) }));
    const load = commandsOf(sim, "load_deck").at(-1);
    expect(load?.item.itemId).toBe("other");
    expect(commandsOf(sim, "release_deck").length).toBeGreaterThan(0);
  });

  it("stops for a live broadcast and rejoins the schedule when it ends", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(5_000);
    sim.send((now) => ({ type: "live_start", now }));
    expect(status(sim)).toBe("live");
    expect(sim.silentMs(sim.now, sim.now + 1_000)).toBe(1_000);
    sim.run(sim.now + 30_000);
    sim.send((now) => ({ type: "live_end", now, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + sim.now) }));
    sim.run(sim.now + 3_000);
    expect(status(sim)).toBe("playing");
  });

  it("pauses for the idle guard and resumes at live position", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(5_000);
    sim.send((now) => ({ type: "afk_pause", now }));
    expect(status(sim)).toBe("paused_idle");
    sim.run(sim.now + 20_000);
    expect(sim.silentMs(sim.now - 10_000, sim.now)).toBe(10_000);
    sim.send((now) => ({ type: "afk_resume", now }));
    sim.run(sim.now + 2_000);
    expect(status(sim)).toBe("playing");
  });

  it("user pause releases both decks and the machine needs no wake-up while idle", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 600_000)];
    sim.start();
    sim.run(5_000);
    sim.send((now) => ({ type: "user_pause", now }));
    expect(sim.state.transport.kind).toBe("idle");
    expect(sim.state.decks.A.slot).toBeNull();
    sim.send((now) => ({ type: "wake", now, randomUnit: 0.5 }));
    expect(commandsOf(sim, "load_deck")).toHaveLength(1);
  });
});

describe("playback machine: the last slow retry", () => {
  const fail = (sim: Rig, at: number) =>
    sim.send({ type: "deck_error", now: monoMs(at), deck: "A", generation: sim.state.decks.A.slot?.generation ?? 0, code: "network", randomUnit: 0.5 });
  const rig = (lastRetryDelayMs: number) => {
    const sim = new Rig({ ...FAR, maxReconnectAttempts: 1, reconnectBaseDelayMs: 1_000, lastRetryDelayMs });
    sim.start([makeItem("t1", 0, 600_000)]);
    return sim;
  };

  it("waits much longer once, then gives up and says so", () => {
    const sim = rig(60_000);
    fail(sim, 2_000);
    sim.send({ type: "wake", now: monoMs(3_000), randomUnit: 0.5 });
    fail(sim, 4_000);
    expect(sim.state.transport).toEqual({ kind: "recovering", retryAtMono: 64_000, code: "network" });
    sim.send({ type: "wake", now: monoMs(64_000), randomUnit: 0.5 });
    const last = fail(sim, 65_000);
    expect(sim.state.transport).toEqual({ kind: "failed", code: "network" });
    expect(last.commands).toContainEqual({ type: "report_failure", code: "network", attempts: 2 });
  });

  it("can be turned off", () => {
    const sim = rig(0);
    fail(sim, 2_000);
    sim.send({ type: "wake", now: monoMs(3_000), randomUnit: 0.5 });
    fail(sim, 4_000);
    expect(sim.state.transport.kind).toBe("failed");
  });
});
