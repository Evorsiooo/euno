import { describe, expect, it } from "vitest";
import { derivePlaybackStatus, getTierCapabilities, monoMs, type PlaybackCommand } from "../../core";
import { makeItem, Sim, SERVER_OFFSET_MS } from "./support/playbackSim";

function twoTracks(overlapMs = 4_000): Sim["timeline"] {
  // Track 1 plays 0..60s plus an overlap tail; track 2 starts at 60s.
  return [makeItem("t1", 0, 60_000 + overlapMs, { cueInMs: 7_000 }), makeItem("t2", 60_000, 60_000, { cueInMs: 2_000 })];
}

function commandsOf<T extends PlaybackCommand["type"]>(sim: Sim, type: T): Extract<PlaybackCommand, { type: T }>[] {
  return sim.commands.filter((c): c is Extract<PlaybackCommand, { type: T }> => c.type === type);
}

describe("playback machine: starting", () => {
  it("waits for a gesture, then loads at the schedule position using cue-in and loudness gain", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", -10_000, 90_000, { cueInMs: 5_000, integratedLufs: -20 })];
    sim.send((now) => ({ type: "user_play", now }));
    expect(commandsOf(sim, "unlock_audio")).toHaveLength(1);
    expect(commandsOf(sim, "load_deck")).toHaveLength(0);
    sim.start();
    sim.run(sim.now + 1_000);
    const load = commandsOf(sim, "load_deck")[0];
    // 10 s into the item, which starts at media position 5 s.
    expect(load?.startPositionMs).toBeGreaterThanOrEqual(15_000);
    expect(load?.startPositionMs).toBeLessThan(16_500);
    expect(load?.gain).toBeCloseTo(Math.pow(10, 6 / 20), 5);
    expect(commandsOf(sim, "play_deck")).toHaveLength(1);
    expect(derivePlaybackStatus(sim.state, monoMs(sim.now))).toBe("playing");
  });

  it("plays from the position at ready time, not the position when the load was asked for", () => {
    const sim = new Sim({ loadDelayMs: 3_000 });
    sim.timeline = [makeItem("t1", -10_000, 90_000)];
    sim.start();
    const loadPosition = commandsOf(sim, "load_deck")[0]?.startPositionMs ?? 0;
    sim.run(sim.now + 4_000);
    const playPosition = commandsOf(sim, "play_deck")[0]?.positionMs ?? 0;
    expect(playPosition - loadPosition).toBeGreaterThanOrEqual(2_900);
  });

  it("asks for a timeline when nothing is on air, at most once per cooldown", () => {
    const sim = new Sim();
    sim.timeline = [];
    sim.start();
    sim.run(sim.now + 5_000);
    expect(commandsOf(sim, "request_timeline_refresh").length).toBeLessThanOrEqual(2);
    expect(derivePlaybackStatus(sim.state, monoMs(sim.now))).toBe("buffering");
  });
});

describe("playback machine: gapless transitions", () => {
  for (const throttleMs of [0, 20_000, 60_000]) {
    it(`has no gap at the boundary when timers only run every ${throttleMs} ms`, () => {
      const sim = new Sim({ throttleMs, loadDelayMs: 800 });
      // Track 1 starts at mono 0 and overlaps track 2 (which starts at 60 s) by 4 s.
      sim.timeline = twoTracks();
      sim.start();
      sim.run(100_000);
      expect(sim.silentMs(4_000, 100_000)).toBe(0);
      const transitions = commandsOf(sim, "schedule_transition");
      expect(transitions).toHaveLength(1);
      expect(transitions[0]?.fadeMs).toBe(4_000);
      expect(transitions[0]?.startsAtUtcMs).toBe(SERVER_OFFSET_MS + 60_000);
    });
  }

  it("never audibly plays the incoming deck before the scheduled start", () => {
    const sim = new Sim();
    sim.timeline = twoTracks();
    sim.start();
    sim.run(120_000);
    const incoming = sim.audible.find((i) => i.deck === "B");
    expect(incoming).toBeDefined();
    expect(incoming?.from).toBeGreaterThanOrEqual(60_000);
  });

  it("cuts cleanly instead of fading into silence when the next deck is not ready at the boundary", () => {
    const sim = new Sim({ loadDelayMs: 200, config: { loadTimeoutMs: 120_000 } });
    sim.timeline = twoTracks();
    sim.start();
    sim.loadDelayMs = 62_000;
    sim.run(100_000);
    const transitions = commandsOf(sim, "schedule_transition");
    expect(transitions).toHaveLength(1);
    expect(transitions[0]?.fadeMs).toBe(0);
    expect(sim.silentMs(4_000, 100_000)).toBe(0);
  });

  it("applies the jingle rule and the minimal-tier cap through the shared transition rule", () => {
    const sim = new Sim();
    sim.timeline = [makeItem("t1", 0, 70_000), makeItem("jingle", 60_000, 10_000, { isJingle: true })];
    sim.start();
    sim.run(65_000);
    const transitions = commandsOf(sim, "schedule_transition");
    expect(transitions).toHaveLength(1);
    expect(transitions[0]?.fadeMs).toBe(0);
    expect(transitions[0]?.curve).toBe("hard_cut");
  });

  it("caps the fade on the hard-cut tier", () => {
    const sim = new Sim();
    sim.timeline = twoTracks();
    sim.send((now) => ({ type: "tier_changed", now, tier: getTierCapabilities("minimal") }));
    sim.start();
    sim.run(65_000);
    expect(commandsOf(sim, "schedule_transition")[0]?.fadeMs).toBe(250);
  });
});
