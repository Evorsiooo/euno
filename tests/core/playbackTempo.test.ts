import { describe, expect, it } from "vitest";
import { getTierCapabilities, mediaAdvanceMs, monoMs, parseScheduledTimeline, utcMs, type PlaybackCommand, type PlaybackMachineConfig, type DeviceTier } from "../../core";
import { makeItem, SERVER_OFFSET_MS, Sim } from "./support/playbackSim";
import { Rig } from "./support/rig";

const tempoShape = { ratio: 1.05, holdMs: 4_000, returnMs: 10_000 };
const of = <T extends PlaybackCommand["type"]>(cmds: readonly PlaybackCommand[], type: T) =>
  cmds.filter((c): c is Extract<PlaybackCommand, { type: T }> => c.type === type);

/** Track 1 ends at 64 s; track 2 starts at 60 s, so the overlap is 4 s. */
function tempoTimeline() {
  return [makeItem("t1", 0, 64_000), makeItem("t2", 60_000, 60_000, { tempoRatio: tempoShape.ratio, tempoReturnMs: tempoShape.returnMs })];
}

function tempoSim(tier?: DeviceTier): Sim {
  const sim = new Sim({ loadDelayMs: 800 });
  sim.timeline = tempoTimeline();
  if (tier !== undefined) {
    sim.send((now) => ({ type: "tier_changed", now, tier: getTierCapabilities(tier) }));
  }
  sim.start();
  return sim;
}

describe("playback machine: tempo matching on the incoming deck", () => {
  it("sets the speed when the standby deck loads and asks the host to ease it back after the overlap", () => {
    const sim = tempoSim();
    sim.run(40_000);
    const generation = sim.state.decks.B.slot?.generation;
    expect(of(sim.commands, "set_deck_rate")).toEqual([{ type: "set_deck_rate", deck: "B", rate: 1.05 }]);
    expect(of(sim.commands, "ramp_deck_rate")).toEqual([
      { type: "ramp_deck_rate", deck: "B", generation, fromRate: 1.05, toRate: 1, startsAtUtcMs: SERVER_OFFSET_MS + 64_000, durationMs: 10_000 },
    ]);
    // The rate is set after the load command that creates the slot.
    const types = sim.commands.map((c) => c.type);
    expect(types.indexOf("set_deck_rate")).toBeGreaterThan(types.lastIndexOf("load_deck") - 1);
  });

  it("keeps the incoming deck on the planned position the whole time, with no seek and no nudge", () => {
    const sim = tempoSim();
    for (const mono of [61_000, 63_500, 66_000, 70_000, 74_500, 80_000]) {
      sim.run(mono);
      const expected = mediaAdvanceMs(tempoShape, mono - 60_000);
      expect(Math.abs(sim.position("B") - expected)).toBeLessThanOrEqual(3);
    }
    expect(of(sim.commands, "seek_deck")).toHaveLength(0);
    expect(of(sim.commands, "set_deck_rate")).toHaveLength(1);
    expect(sim.state.transport).toEqual({ kind: "playing", deck: "B" });
  });

  it("does not tempo match on a lighter tier, and plays the plain fade at rate 1", () => {
    for (const tier of ["lightweight_crossfade", "minimal"] as const) {
      const sim = tempoSim(tier);
      sim.run(80_000);
      expect(of(sim.commands, "set_deck_rate")).toHaveLength(0);
      expect(of(sim.commands, "ramp_deck_rate")).toHaveLength(0);
      expect(sim.state.decks.B.slot?.item.tempoRatio).toBe(1);
      expect(Math.abs(sim.position("B") - 20_000)).toBeLessThanOrEqual(3);
    }
  });

  it("a step-down during the ramp lets it finish and only changes the next transition", () => {
    const sim = tempoSim();
    sim.run(66_000);
    sim.send((now) => ({ type: "tier_changed", now, tier: getTierCapabilities("minimal") }));
    sim.run(80_000);
    expect(Math.abs(sim.position("B") - mediaAdvanceMs(tempoShape, 20_000))).toBeLessThanOrEqual(3);
    expect(of(sim.commands, "set_deck_rate")).toHaveLength(1);
    expect(sim.state.decks.B.slot?.item.tempoRatio).toBe(1.05);
  });

  it("a track that is listed only after its ramp began is loaded with a ramp in the past and still follows the plan", () => {
    const sim = new Sim({ loadDelayMs: 800 });
    const current = makeItem("t1", 0, 80_000);
    // The server's hold is 1 s, so the ramp starts at 61 s. The listener only hears about the track at 63 s.
    const late = makeItem("t2", 60_000, 60_000, { tempoRatio: 1.05, tempoReturnMs: 10_000, tempoHoldMs: 1_000 });
    sim.timeline = [current];
    sim.start();
    sim.run(63_000);
    sim.timeline = [current, late];
    sim.send((now) => ({ type: "timeline_loaded", now, items: parseScheduledTimeline(sim.timeline).items, serverNowUtcMs: utcMs(sim.serverNow()) }));
    expect(of(sim.commands, "set_deck_rate")).toEqual([{ type: "set_deck_rate", deck: "B", rate: 1.05 }]);
    expect(of(sim.commands, "ramp_deck_rate")).toMatchObject([{ deck: "B", startsAtUtcMs: SERVER_OFFSET_MS + 61_000, durationMs: 10_000 }]);
    const plan = { ratio: 1.05, holdMs: 1_000, returnMs: 10_000 };
    for (const mono of [64_000, 66_000, 70_000, 72_000, 80_000]) {
      sim.run(mono);
      expect(Math.abs(sim.position("B") - mediaAdvanceMs(plan, mono - 60_000))).toBeLessThanOrEqual(3);
    }
    // Past the end of the ramp the deck moves at rate 1.
    const at80 = sim.position("B");
    sim.run(90_000);
    expect(sim.position("B") - at80).toBe(10_000);
    expect(of(sim.commands, "seek_deck")).toHaveLength(0);
    expect(sim.silentMs(4_000, 90_000)).toBe(0);
  });

  it("a host without pitch-preserving rate reports the tier as not allowing it, and nothing is sent", () => {
    const sim = new Sim({ loadDelayMs: 800 });
    sim.timeline = tempoTimeline();
    sim.send((now) => ({ type: "tier_changed", now, tier: { ...getTierCapabilities("full"), allowTempoMatch: false } }));
    sim.start();
    sim.run(80_000);
    expect(of(sim.commands, "ramp_deck_rate")).toHaveLength(0);
    expect(sim.silentMs(4_000, 80_000)).toBe(0);
  });

  it("the fade is not delayed or changed by tempo matching", () => {
    const sim = tempoSim();
    sim.run(100_000);
    expect(sim.silentMs(4_000, 100_000)).toBe(0);
    expect(of(sim.commands, "schedule_transition")).toMatchObject([{ fadeMs: 4_000, startsAtUtcMs: SERVER_OFFSET_MS + 60_000, toStartPositionMs: 0 }]);
  });

  it("a late cut starts the incoming deck where the plan says it should be", () => {
    const sim = new Sim({ loadDelayMs: 800, config: { preloadLeadMs: 1_000 } });
    sim.timeline = tempoTimeline();
    sim.start();
    // The standby deck only becomes ready after the overlap has begun: the load takes 3 s longer than the lead.
    sim.loadDelayMs = 3_000;
    sim.run(100_000);
    const transition = of(sim.commands, "schedule_transition")[0];
    expect(transition).toBeDefined();
    if (transition !== undefined) {
      const startedAt = transition.startsAtUtcMs - SERVER_OFFSET_MS;
      expect(Math.abs(transition.toStartPositionMs - mediaAdvanceMs(tempoShape, Math.max(0, startedAt - 60_000)))).toBeLessThanOrEqual(1);
    }
  });
});

describe("playback machine: joining in the middle of a tempo plan", () => {
  const FAR: PlaybackMachineConfig = { suspendGapMs: 1e9, clockStaleAfterMs: 1e9, stallThresholdMs: 1e9, loadTimeoutMs: 1e9, timelineRefreshLeadMs: 0, preloadLeadMs: 0, driftCheckIntervalMs: 1, driftMaxSampleAgeMs: 10_000 };
  // Track 2 started 8 s before the listener's clock reading and holds for 4 s, then eases back over 10 s.
  const items = [makeItem("t1", -70_000, 66_000), makeItem("t2", -8_000, 60_000, { tempoRatio: 1.05, tempoReturnMs: 10_000 })];

  function joined(): Rig {
    const rig = new Rig(FAR);
    rig.start(items, 1_000);
    rig.ready("A", 1_200);
    return rig;
  }

  it("plays at the planned speed for this moment and finishes the ramp", () => {
    const rig = joined();
    const play = of(rig.all, "play_deck")[0];
    const elapsedMs = 9_200;
    expect(play?.positionMs).toBe(Math.round(mediaAdvanceMs(tempoShape, elapsedMs)));
    const rate = of(rig.all, "set_deck_rate")[0];
    expect(rate?.rate).toBeCloseTo(1.05 - (0.05 * (elapsedMs - 4_000)) / 10_000, 9);
    expect(of(rig.all, "ramp_deck_rate")[0]).toMatchObject({ fromRate: 1.05, toRate: 1, startsAtUtcMs: SERVER_OFFSET_MS - 4_000, durationMs: 10_000 });
  });

  it("sends nothing once the plan is over, and still starts at the right position", () => {
    // The listener's clock reading is at elapsed 9 s; the deck is ready exactly 5 s later, when the ramp ends (elapsed 14 s).
    const rig = new Rig(FAR);
    rig.start(items, 1_000);
    rig.ready("A", 6_000);
    expect(of(rig.all, "set_deck_rate")).toHaveLength(0);
    expect(of(rig.all, "ramp_deck_rate")).toHaveLength(0);
    expect(of(rig.all, "play_deck")[0]?.positionMs).toBe(Math.round(mediaAdvanceMs(tempoShape, 14_000)));
    const late = new Rig(FAR);
    late.start(items, 1_000);
    late.ready("A", 5_999);
    expect(of(late.all, "set_deck_rate")).toHaveLength(1);
    expect(of(late.all, "ramp_deck_rate")).toHaveLength(1);
  });

  it("makes no correction while the plan runs, then corrects around rate 1", () => {
    const rig = joined();
    const generation = rig.state.decks.A.slot?.generation ?? -1;
    const sendAt = (mono: number, mediaMs: number): PlaybackCommand[] => {
      const report = rig.send({ type: "deck_progress", now: monoMs(mono), deck: "A", generation, mediaMs: mediaMs as never }).commands;
      return [...report, ...rig.send({ type: "wake", now: monoMs(mono), randomUnit: 0.5 }).commands];
    };
    // Mid-plan, even a wild position is left alone: the host owns the speed and a seek would be heard.
    expect(sendAt(3_000, 1_000)).toEqual([]);
    // The plan ends 6 s after the reading (elapsed 14 s). Three hundred ms behind then gets a normal nudge.
    const planned = mediaAdvanceMs(tempoShape, 15_000);
    const commands = sendAt(7_000, planned - 300);
    expect(of(commands, "set_deck_rate")).toEqual([{ type: "set_deck_rate", deck: "A", rate: 1.03 }]);
    expect(of(commands, "seek_deck")).toHaveLength(0);
  });

  it("a position report taken inside the plan is advanced at the planned speed", () => {
    // Elapsed time at the listener's clock reading is 4 s, just as the hold ends.
    const rig = new Rig(FAR);
    rig.start([makeItem("t1", -70_000, 71_000), makeItem("t2", -3_000, 60_000, { tempoRatio: 1.05, tempoReturnMs: 10_000 })], 1_000);
    rig.ready("A", 1_200);
    const generation = rig.state.decks.A.slot?.generation ?? -1;
    // Reported at elapsed 4.5 s and judged ten seconds later, after the whole ramp. Advancing it at rate 1 would look 250 ms behind.
    const report = rig.send({ type: "deck_progress", now: monoMs(1_500), deck: "A", generation, mediaMs: Math.round(mediaAdvanceMs(tempoShape, 4_500)) as never }).commands;
    const commands = [...report, ...rig.send({ type: "wake", now: monoMs(11_500), randomUnit: 0.5 }).commands];
    expect(of(commands, "set_deck_rate")).toHaveLength(0);
    expect(of(commands, "seek_deck")).toHaveLength(0);
  });
});
