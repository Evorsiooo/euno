import { describe, expect, it } from "vitest";
import { DeckHost, type AudioContextLike, type DeckElement } from "../../app/features/player/model/deckHost";
import { outputDelayMs } from "../../app/features/player/model/outputDelay";
import { PlaybackSession } from "../../app/features/player/model/playbackSession";
import { PLAYER_FALLBACK, playerSettingsFromAnswer, type PlayerSettings } from "../../app/features/player/model/playerSettings";
import { mediaMs, utcMs, type MonoMs, type PlaybackEvent } from "../../core";

const CLOCK = { offsetMs: 1_000_000, rttMs: 10, anchoredAtMonoMs: 0 };

/** A context whose output device plays `delayMs` behind the audio clock. */
function context(over: { state?: string; currentTime?: number; stamp?: () => { contextTime?: number; performanceTime?: number } } = {}) {
  const gains: string[][] = [];
  const ctx = {
    currentTime: over.currentTime ?? 10,
    state: over.state ?? "running",
    destination: {},
    resume: () => Promise.resolve(),
    createGain: () => {
      const calls: string[] = [];
      gains.push(calls);
      const gain = {
        value: 1,
        cancelScheduledValues: () => undefined,
        setValueAtTime: (value: number, at: number) => void calls.push(`set ${value} ${at.toFixed(3)}`),
        linearRampToValueAtTime: (value: number, at: number) => void calls.push(`ramp ${value} ${at.toFixed(3)}`),
      };
      return { gain, connect: () => undefined };
    },
    createMediaElementSource: () => ({ connect: (n: unknown) => ({ connect: () => n }) }),
    addEventListener: () => undefined,
    ...(over.stamp === undefined ? {} : { getOutputTimestamp: over.stamp }),
  } satisfies AudioContextLike;
  return { ctx, gains };
}

describe("outputDelayMs", () => {
  const now = 5_000;
  const at = (stamp: () => { contextTime?: number; performanceTime?: number }) => outputDelayMs(context({ stamp }).ctx, now, CLOCK, 1_000);

  it("is how far the audio clock is ahead of what the device plays", () => {
    expect(at(() => ({ contextTime: 9.8, performanceTime: now }))).toBe(200);
    // A reading taken a little earlier counts the time since.
    expect(at(() => ({ contextTime: 9.75, performanceTime: now - 50 }))).toBe(200);
  });

  it("switched off is 0, whatever the browser says", () => {
    expect(outputDelayMs(context().ctx, now, CLOCK, 0)).toBe(0);
  });

  it("is null when there is nothing to go by", () => {
    expect(outputDelayMs(context().ctx, now, CLOCK, 1_000)).toBeNull();
    const good = () => ({ contextTime: 9.8, performanceTime: now });
    expect(outputDelayMs(context({ stamp: good, state: "suspended" }).ctx, now, CLOCK, 1_000)).toBeNull();
    expect(outputDelayMs(context({ stamp: good }).ctx, now, null, 1_000)).toBeNull();
  });

  it.each([
    ["zeros before audio runs", { contextTime: 0, performanceTime: 0 }],
    ["missing members", {}],
    ["not numbers", { contextTime: Number.NaN, performanceTime: Number.POSITIVE_INFINITY }],
    ["negative", { contextTime: -1, performanceTime: now }],
    ["heard before it was handled", { contextTime: 10.5, performanceTime: now }],
    ["longer than the cap", { contextTime: 8, performanceTime: now }],
    ["a timestamp from long ago", { contextTime: 9.8, performanceTime: 100 }],
    ["a timestamp in another unit", { contextTime: 9.8, performanceTime: now * 1_000 }],
    ["too big to hold", { contextTime: 1e300, performanceTime: now }],
  ])("is null for %s", (_name, stamp) => {
    expect(at(() => stamp)).toBeNull();
  });

  it("never throws", () => {
    expect(
      at(() => {
        throw new Error("InvalidStateError");
      }),
    ).toBeNull();
  });
});

class Element implements DeckElement {
  src = "";
  preload = "";
  currentTime = 0;
  playbackRate = 1;
  preservesPitch = true;
  duration = 120;
  ended = false;
  listeners = new Map<string, () => void>();
  play = () => Promise.resolve();
  pause = () => undefined;
  load = () => undefined;
  removeAttribute = () => undefined;
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
}

function host(delay: () => number | null) {
  const { ctx, gains } = context();
  const elements = { A: new Element(), B: new Element() };
  const timeouts: { ms: number; run: () => void }[] = [];
  const events: PlaybackEvent[] = [];
  const deck = new DeckHost({
    elements,
    context: ctx,
    timers: { setTimeout: (run, ms) => timeouts.push({ run, ms }), clearTimeout: () => undefined, setInterval: () => 1, clearInterval: () => undefined },
    serverNowUtcMs: () => 0,
    send: (build) => events.push(build(0 as MonoMs)),
    random: () => 0.5,
    preRollMs: 0,
    rampStepMs: 50,
    canPreservePitch: true,
    outputDelayMs: delay,
  });
  const fade = (startsAt: number) =>
    deck.execute({ type: "schedule_transition", fromDeck: "A", toDeck: "B", toGeneration: 0, startsAtUtcMs: utcMs(startsAt), fadeMs: 4_000, curve: "linear", fromGain: 1, toGain: 1, toStartPositionMs: mediaMs(2_000) });
  // Gain 0 is the master, then deck A and deck B.
  return { deck, elements, gains, timeouts, events, fade };
}

describe("DeckHost with an output delay", () => {
  it("places the fade and the incoming track early by the delay", () => {
    const h = host(() => 200);
    h.fade(30_000);
    expect(h.gains[2]).toContain("ramp 1 43.800");
    expect(h.timeouts[0]?.ms).toBe(29_800);
  });

  it("without a reading schedules as it did before", () => {
    const h = host(() => null);
    h.fade(30_000);
    expect(h.gains[2]).toContain("ramp 1 44.000");
    expect(h.timeouts[0]?.ms).toBe(30_000);
  });

  it("keeps the last good reading when a later one fails", () => {
    let reading: number | null = 200;
    const h = host(() => reading);
    h.fade(30_000);
    reading = null;
    h.timeouts.length = 0;
    h.fade(30_000);
    expect(h.timeouts[0]?.ms).toBe(29_800);
  });

  it("a fade due now is not put in the past, and the incoming track starts that far in", () => {
    const h = host(() => 500);
    let played = -1;
    h.elements.B.play = () => ((played = h.elements.B.currentTime), Promise.resolve());
    h.fade(100);
    expect(h.gains[2]).toContain("set 0 10.000");
    expect(h.timeouts[0]?.ms).toBe(0);
    h.timeouts[0]?.run();
    expect(played).toBeCloseTo(2.4, 3);
  });

  it("runs the elements ahead and tells the machine the position that is heard", () => {
    const h = host(() => 200);
    h.deck.execute({ type: "play_deck", deck: "A", generation: 0, positionMs: mediaMs(10_000) });
    expect(h.elements.A.currentTime).toBeCloseTo(10.2, 3);
    h.elements.A.listeners.get("timeupdate")?.();
    expect(h.events.at(-1)).toMatchObject({ type: "deck_progress", mediaMs: 10_000 });
    h.deck.execute({ type: "seek_deck", deck: "A", generation: 0, positionMs: mediaMs(20_000) });
    expect(h.elements.A.currentTime).toBeCloseTo(20.2, 3);
    h.elements.A.currentTime = 0.05;
    h.elements.A.listeners.get("timeupdate")?.();
    expect(h.events.at(-1)).toMatchObject({ mediaMs: 0 });
  });
});

function session(settings: PlayerSettings = PLAYER_FALLBACK) {
  let mono = 1_000;
  let wake: () => void = () => undefined;
  /** How long the next clock read takes, and what the server's clock is off by in it. */
  const next = { rtt: 10, offset: 1_000_000, fails: false };
  let reads = 0;
  const made = new PlaybackSession({
    channelId: "main",
    settings: { ...settings, clockSamples: 1 },
    sources: {
      fetchServerTime: () => {
        reads += 1;
        if (next.fails) return Promise.reject(new Error("down"));
        const utc = mono + next.rtt / 2 + next.offset;
        mono += next.rtt;
        return Promise.resolve(utc);
      },
      fetchTimeline: () => Promise.resolve([]),
    },
    page: { onWake: (run) => ((wake = run), () => undefined) },
    elements: { A: new Element(), B: new Element() },
    context: context().ctx,
    timers: { setTimeout: () => 1, clearTimeout: () => undefined, setInterval: () => 1, clearInterval: () => undefined },
    monoNow: () => mono,
    random: () => 0.5,
    canPreservePitch: true,
  });
  const read = async (rtt: number, offset: number) => {
    next.rtt = rtt;
    next.offset = offset;
    made.refreshTimeline();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  const offset = () => (made.serverNow() ?? Number.NaN) - mono;
  return { made, read, offset, next, pass: (ms: number) => (mono += ms), wake: () => wake(), reads: () => reads };
}

const limits = { ...PLAYER_FALLBACK, clockStaleAfterMs: 1_000, clockTrackMaxRttMs: 500, clockHistorySize: 3 };

describe("PlaybackSession server clock", () => {
  it("plays by a slow reading when there is none, and a quick one replaces it", async () => {
    const t = session(limits);
    await t.read(900, 1_000_000);
    expect(t.offset()).toBe(1_000_000);
    // The stand-in is out of date at once, so the next schedule read asks again.
    await t.read(50, 2_000_000);
    expect(t.offset()).toBe(2_000_000);
    t.made.close();
  });

  it("a slow reading never replaces a clock already held", async () => {
    const t = session(limits);
    await t.read(50, 1_000_000);
    t.pass(2_000);
    await t.read(900, 2_000_000);
    expect(t.reads()).toBe(2);
    expect(t.offset()).toBe(1_000_000);
    t.made.close();
  });

  it("does not read again while the reading is fresh, and does once it is stale", async () => {
    const t = session(limits);
    await t.read(50, 1_000_000);
    t.pass(500);
    await t.read(50, 2_000_000);
    expect(t.reads()).toBe(1);
    t.pass(600);
    await t.read(50, 2_000_000);
    expect(t.reads()).toBe(2);
    expect(t.offset()).toBe(2_000_000);
    t.made.close();
  });

  it("a failed refresh keeps the clock", async () => {
    const t = session(limits);
    await t.read(50, 1_000_000);
    t.pass(2_000);
    t.next.fails = true;
    await t.read(50, 2_000_000);
    expect(t.offset()).toBe(1_000_000);
    t.made.close();
  });

  it("prefers the quickest of its recent readings, up to the history size", async () => {
    const t = session({ ...limits, clockStaleAfterMs: 1_000_000 });
    const resync = async (rtt: number, offset: number) => {
      t.next.rtt = rtt;
      t.next.offset = offset;
      t.made.dispatch((now) => ({ type: "woke", now, randomUnit: 0 }));
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    };
    t.next.rtt = 200;
    t.made.play();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    await resync(20, 3_000_000);
    await resync(300, 4_000_000);
    expect(t.offset()).toBe(3_000_000);
    await resync(300, 4_000_000);
    await resync(300, 4_000_000);
    await resync(300, 4_000_000);
    expect(t.offset()).toBe(4_000_000);
    t.made.close();
  });

  it("after a wake a slower good reading replaces the older quicker one", async () => {
    const t = session({ ...limits, clockStaleAfterMs: 1_000_000 });
    await t.read(20, 1_000_000);
    t.wake();
    await t.read(300, 2_000_000);
    expect(t.offset()).toBe(2_000_000);
    t.made.close();
  });

  it("after a wake even a too-slow reading replaces the clock, once", async () => {
    const t = session({ ...limits, clockStaleAfterMs: 1_000_000 });
    await t.read(20, 1_000_000);
    t.wake();
    await t.read(900, 2_000_000);
    expect(t.offset()).toBe(2_000_000);
    t.made.close();
  });

  it("new settings keep the clock in use and apply their limit", async () => {
    const t = session(limits);
    await t.read(50, 1_000_000);
    t.made.applySettings({ ...limits, clockSamples: 1, clockTrackMaxRttMs: 40 });
    await t.read(50, 2_000_000);
    expect(t.offset()).toBe(1_000_000);
    t.made.close();
  });

  it("takes the three clock numbers from the station, and keeps the fallbacks for bad ones", () => {
    const good = playerSettingsFromAnswer({ settings: { clocks: { outputStaleAfterMs: 7, outputMaxRttMs: 0, outputHistorySize: 2, outputMaxLatencyMs: 0 } } });
    expect(good).toMatchObject({ clockStaleAfterMs: 7, clockTrackMaxRttMs: 0, clockHistorySize: 2, outputMaxLatencyMs: 0 });
    const bad = playerSettingsFromAnswer({ settings: { clocks: { outputStaleAfterMs: 0, outputMaxRttMs: -1, outputHistorySize: "4", outputMaxLatencyMs: Number.NaN } } });
    expect(bad).toMatchObject({ clockStaleAfterMs: 60_000, clockTrackMaxRttMs: 5_000, clockHistorySize: 8, outputMaxLatencyMs: 1_000 });
  });
});
