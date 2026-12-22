import { describe, expect, it } from "vitest";
import { DeckHost, type AudioContextLike, type DeckElement, type DeckTimers } from "../../app/features/player/model/deckHost";
import { PlaybackSession, type PlayerSources } from "../../app/features/player/model/playbackSession";
import { PLAYER_FALLBACK } from "../../app/features/player/model/playerSettings";
import { mediaMs, utcMs, type ScheduledTimelineItem } from "../../core";

class FakeElement implements DeckElement {
  src = "";
  preload = "";
  currentTime = 0;
  playbackRate = 1;
  preservesPitch = false;
  duration = 120;
  ended = false;
  playing = false;
  listeners = new Map<string, (() => void)[]>();
  play(): Promise<void> {
    this.playing = true;
    return Promise.resolve();
  }
  pause(): void {
    this.playing = false;
    this.fire("pause");
  }
  load(): void {}
  removeAttribute(name: string): void {
    if (name === "src") this.src = "";
  }
  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  fire(type: string): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, type === "canplay" ? [] : list);
    for (const l of list) l();
  }
}

function fakeContext(): AudioContextLike & { resumed: number } {
  const gain = () => ({ gain: { value: 1, cancelScheduledValues: () => undefined, setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined }, connect: () => undefined });
  const ctx = {
    currentTime: 0,
    state: "suspended",
    resumed: 0,
    destination: {},
    resume() {
      ctx.resumed += 1;
      ctx.state = "running";
      return Promise.resolve();
    },
    createGain: gain,
    createMediaElementSource: () => ({ connect: (n: unknown) => ({ connect: () => n }) }),
    addEventListener: () => undefined,
  };
  return ctx;
}

function setup(items: (now: number) => ScheduledTimelineItem[], over: { settings?: typeof PLAYER_FALLBACK; timelineFails?: boolean } = {}) {
  let mono = 1_000;
  const wall = 1_700_000_000_000;
  const timeouts: { at: number; run: () => void; id: number }[] = [];
  const intervals: { every: number; run: () => void; id: number }[] = [];
  let nextId = 1;
  const timers: DeckTimers = {
    setTimeout: (run, ms) => {
      const id = nextId++;
      timeouts.push({ at: mono + ms, run, id });
      return id;
    },
    clearTimeout: (id) => {
      const i = timeouts.findIndex((t) => t.id === id);
      if (i >= 0) timeouts.splice(i, 1);
    },
    setInterval: (run, every) => {
      const id = nextId++;
      intervals.push({ every, run, id });
      return id;
    },
    clearInterval: (id) => {
      const i = intervals.findIndex((t) => t.id === id);
      if (i >= 0) intervals.splice(i, 1);
    },
  };
  const elements = { A: new FakeElement(), B: new FakeElement() };
  const context = fakeContext();
  let wake: () => void = () => undefined;
  let clockReads = 0;
  let timelineReads = 0;
  const sources: PlayerSources = {
    fetchServerTime: () => {
      clockReads += 1;
      return Promise.resolve(wall + (mono - 1_000));
    },
    fetchTimeline: () => {
      timelineReads += 1;
      return over.timelineFails === true ? Promise.reject(new Error("down")) : Promise.resolve(items(wall));
    },
  };
  const session = new PlaybackSession({
    channelId: "main",
    ...(over.settings === undefined ? {} : { settings: over.settings }),
    sources,
    page: { onWake: (run) => ((wake = run), () => undefined) },
    elements,
    context,
    timers,
    monoNow: () => mono,
    random: () => 0.5,
    canPreservePitch: true,
  });
  const flush = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  const advance = async (ms: number) => {
    const target = mono + ms;
    for (;;) {
      const due = timeouts.filter((t) => t.at <= target).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      timeouts.splice(timeouts.indexOf(due), 1);
      mono = Math.max(mono, due.at);
      due.run();
      await flush();
    }
    mono = target;
    for (const i of intervals) i.run();
    await flush();
  };
  return { session, elements, context, flush, advance, wake: () => wake(), reads: () => ({ clockReads, timelineReads }), getMono: () => mono };
}

const track = (id: string, startUtcMs: number, durationMs: number): ScheduledTimelineItem => ({
  channelId: "main",
  itemId: id,
  trackId: id,
  mediaUrl: `https://media.example/${id}.mp3`,
  startUtcMs,
  durationMs,
  cueInMs: 0,
  integratedLufs: null,
  truePeakDb: null,
  isJingle: false,
});

describe("PlaybackSession", () => {
  it("starts silent and idle", () => {
    const t = setup(() => []);
    expect(t.session.getSnapshot()).toMatchObject({ status: "idle", wantsPlay: false, current: null, idlePrompt: false });
    t.session.close();
  });

  it("play: unlocks audio, reads the clock and the schedule, loads and starts the first track", async () => {
    const t = setup((wall) => [track("a", wall - 5_000, 60_000), track("b", wall + 55_000, 60_000)]);
    const seen: string[] = [];
    t.session.subscribe(() => seen.push(t.session.getSnapshot().status));
    t.session.play();
    await t.flush();
    expect(t.context.resumed).toBe(1);
    expect(t.reads().clockReads).toBeGreaterThanOrEqual(1);
    expect(t.reads().timelineReads).toBeGreaterThanOrEqual(1);
    const loaded = [t.elements.A, t.elements.B].find((e) => e.src !== "");
    expect(loaded?.src).toBe("https://media.example/a.mp3");
    loaded?.fire("canplay");
    await t.flush();
    expect(loaded?.playing).toBe(true);
    expect(t.session.getSnapshot().status).toBe("playing");
    expect(t.session.getSnapshot().current?.itemId).toBe("a");
    expect(t.session.getSnapshot().next?.itemId).toBe("b");
    expect(seen.length).toBeGreaterThan(0);
    t.session.close();
  });

  it("a failing schedule read is quiet and the player asks again later", async () => {
    const t = setup(() => [], { timelineFails: true });
    t.session.play();
    await t.flush();
    const first = t.reads().timelineReads;
    expect(first).toBeGreaterThanOrEqual(1);
    expect(["buffering", "unlocking", "idle", "recovering"]).toContain(t.session.getSnapshot().status);
    await t.advance(60_000);
    expect(t.reads().timelineReads).toBeGreaterThan(first);
    t.session.close();
  });

  it("pause stops the deck and the status says so", async () => {
    const t = setup((wall) => [track("a", wall - 5_000, 60_000)]);
    t.session.play();
    await t.flush();
    const loaded = [t.elements.A, t.elements.B].find((e) => e.src !== "");
    loaded?.fire("canplay");
    await t.flush();
    t.session.pause();
    await t.flush();
    expect(loaded?.playing).toBe(false);
    expect(t.session.getSnapshot()).toMatchObject({ status: "idle", wantsPlay: false });
    t.session.close();
  });

  it("the idle prompt appears after the station's time, an answer clears it, silence pauses", async () => {
    const settings = { ...PLAYER_FALLBACK, afk: { enabled: true, idlePromptAfterMs: 10_000, autoPauseAfterPromptMs: 5_000 }, idleCheckIntervalMs: 1_000 };
    const t = setup((wall) => [track("a", wall - 5_000, 600_000)], { settings });
    t.session.play();
    await t.flush();
    await t.advance(10_500);
    expect(t.session.getSnapshot().idlePrompt).toBe(true);
    t.session.confirmListening();
    expect(t.session.getSnapshot().idlePrompt).toBe(false);
    await t.advance(10_500);
    expect(t.session.getSnapshot().idlePrompt).toBe(true);
    await t.advance(5_500);
    expect(t.session.getSnapshot().idlePrompt).toBe(false);
    expect(t.session.getSnapshot().status).toBe("paused_idle");
    t.session.close();
  });

  it("the idle prompt never shows while it is switched off", async () => {
    const settings = { ...PLAYER_FALLBACK, idleCheckIntervalMs: 1_000 };
    const t = setup((wall) => [track("a", wall - 5_000, 600_000)], { settings });
    t.session.play();
    await t.flush();
    await t.advance(8_000_000);
    expect(t.session.getSnapshot().idlePrompt).toBe(false);
    t.session.close();
  });

  it("after close nothing runs and the decks are quiet", async () => {
    const t = setup((wall) => [track("a", wall - 5_000, 60_000)]);
    t.session.play();
    await t.flush();
    t.session.close();
    t.session.play();
    t.wake();
    await t.flush();
    expect(t.elements.A.playing || t.elements.B.playing).toBe(false);
  });
});

describe("PlaybackSession: tempo, time limits and ordering", () => {
  it("switches tempo matching off on a device that cannot keep pitch", () => {
    const mk = (canPreservePitch: boolean) =>
      new PlaybackSession({
        channelId: "main",
        sources: { fetchServerTime: () => Promise.resolve(0), fetchTimeline: () => Promise.resolve([]) },
        page: { onWake: () => () => undefined },
        elements: { A: new FakeElement(), B: new FakeElement() },
        context: fakeContext(),
        timers: { setTimeout: () => 1, clearTimeout: () => undefined, setInterval: () => 1, clearInterval: () => undefined },
        monoNow: () => 1_000,
        random: () => 0.5,
        canPreservePitch,
      });
    const without = mk(false);
    const withPitch = mk(true);
    expect(without.machineState().tier.allowTempoMatch).toBe(false);
    expect(withPitch.machineState().tier.allowTempoMatch).toBe(true);
    without.close();
    withPitch.close();
  });

  it("a read that never answers is given up on after the station's time limit", async () => {
    const settings = { ...PLAYER_FALLBACK, requestTimeoutSeconds: 5 };
    let reads = 0;
    const t = setup(() => [], { settings });
    // Replace the schedule read with one that never answers.
    (t.session as unknown as { o: { sources: PlayerSources } }).o.sources.fetchTimeline = () => {
      reads += 1;
      return new Promise(() => undefined);
    };
    t.session.play();
    await t.flush();
    expect(reads).toBe(1);
    await t.advance(6_000);
    await t.advance(60_000);
    expect(reads).toBeGreaterThan(1);
    t.session.close();
  });
});

describe("cancelling a planned fade", () => {
  it("gives the outgoing deck its level back", () => {
    const calls: string[] = [];
    const gains: { value: number }[] = [];
    const context = fakeContext();
    const host = new DeckHost({
      elements: { A: new FakeElement(), B: new FakeElement() },
      context: {
        ...context,
        createGain: () => {
          const name = gains.length;
          const gain = {
            value: 1,
            cancelScheduledValues: () => void calls.push(`cancel ${name}`),
            setValueAtTime: (value: number) => void calls.push(`set ${name} ${value}`),
            linearRampToValueAtTime: (value: number) => void calls.push(`ramp ${name} ${value}`),
          };
          gains.push(gain);
          return { gain, connect: () => undefined };
        },
      },
      timers: { setTimeout: () => 1, clearTimeout: () => undefined, setInterval: () => 1, clearInterval: () => undefined },
      serverNowUtcMs: () => 0,
      send: () => undefined,
      random: () => 0.5,
      preRollMs: 0,
      rampStepMs: 50,
      canPreservePitch: true,
    });
    host.execute({ type: "schedule_transition", fromDeck: "A", toDeck: "B", toGeneration: 2, startsAtUtcMs: utcMs(30_000), fadeMs: 4_000, curve: "equal_power", fromGain: 0.8, toGain: 1, toStartPositionMs: mediaMs(0) });
    calls.length = 0;
    host.execute({ type: "cancel_transition", toDeck: "B" });
    // Gain 0 is the master, 1 is deck A.
    expect(calls).toEqual(["cancel 1", "set 1 0.8"]);
    expect(gains[1]?.value).toBe(0.8);
  });
});
