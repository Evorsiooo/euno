import { describe, expect, it, vi } from "vitest";
import { ExactStart, type ExactStartSettings, type FetchHead } from "../../app/features/player/model/exactStart";
import type { AudioContextLike, DecodedSound, DeckElement } from "../../app/features/player/model/audioParts";
import { fetchHead } from "../../app/features/player/model/fetchHead";

const SETTINGS: ExactStartSettings = { headMs: 4_000, maxKb: 1, toleranceMs: 30, swapMs: 50, checkMs: 100 };

function sound(seconds: number, rate = 1_000): DecodedSound {
  const data = new Float32Array(seconds * rate);
  return { duration: seconds, length: data.length, numberOfChannels: 1, sampleRate: rate, getChannelData: () => data };
}

function gainNode() {
  const log: string[] = [];
  const at = (t: number) => t.toFixed(3);
  const gain = {
    value: 1,
    cancelScheduledValues: (t: number) => void log.push(`cancel ${at(t)}`),
    setValueAtTime: (v: number, t: number) => void log.push(`set ${v} ${at(t)}`),
    linearRampToValueAtTime: (v: number, t: number) => void log.push(`ramp ${v} ${at(t)}`),
  };
  return { gain, log, connect: () => undefined };
}

function setup(over: { allowed?: boolean; settings?: Partial<ExactStartSettings>; decoded?: number; fetch?: FetchHead } = {}) {
  const gains: ReturnType<typeof gainNode>[] = [];
  const sources: { started: [number, number] | null; stops: (number | undefined)[]; disconnected: boolean; buffer: DecodedSound | null }[] = [];
  const clock = { currentTime: 10 };
  const context = {
    get currentTime() {
      return clock.currentTime;
    },
    createGain: () => {
      const node = gainNode();
      gains.push(node);
      return node;
    },
    createBuffer: (_channels: number, length: number, rate: number) => sound(length / rate, rate),
    createBufferSource: () => {
      const s = { started: null as [number, number] | null, stops: [] as (number | undefined)[], disconnected: false, buffer: null };
      sources.push(s);
      return Object.assign(s, {
        connect: () => undefined,
        disconnect: () => void (s.disconnected = true),
        start: (when: number, offset: number) => void (s.started = [when, offset]),
        stop: (when?: number) => void s.stops.push(when),
      });
    },
    decodeAudioData: () => Promise.resolve(sound(over.decoded ?? 12)),
  } as unknown as AudioContextLike;
  const element = () => ({ currentTime: 0, paused: false, seeking: false }) as { currentTime: number; paused: boolean; seeking: boolean };
  const elements = { A: element(), B: element() };
  const reads = vi.fn(over.fetch ?? (() => Promise.resolve(new ArrayBuffer(8))));
  const intervals = new Map<number, () => void>();
  let next = 0;
  const exact = new ExactStart(
    {
      context,
      timers: {
        setTimeout: () => ++next,
        clearTimeout: () => undefined,
        setInterval: (run) => (intervals.set(++next, run), next),
        clearInterval: (id) => void intervals.delete(id),
      },
      elements: elements as unknown as Record<"A" | "B", DeckElement>,
      fetchHead: reads,
      settings: () => ({ ...SETTINGS, ...over.settings }),
      allowed: () => over.allowed ?? true,
      leadInMs: 400,
      requestTimeoutSeconds: () => 5,
    },
    { A: { connect: () => undefined }, B: { connect: () => undefined } },
    { A: {}, B: {} },
  );
  const track = { url: "u", positionMs: 0, durationMs: 60_000, tempoRatio: 1 };
  const flush = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  // Gains 0 and 1 are the gates of decks A and B; each head adds one.
  return { exact, gains, sources, clock, elements, reads, intervals, track, flush };
}

describe("ExactStart", () => {
  it("starts the decoded head at the planned moment and schedules the hand-over on the audio clock", async () => {
    const t = setup();
    t.exact.prepare("B", t.track);
    await t.flush();
    t.exact.schedule("B", 12, 0);
    expect(t.reads).toHaveBeenCalledWith("u", 1_024, expect.anything());
    expect(t.sources[0]?.started).toEqual([12, 0]);
    // Only the head is kept: 4 s, of which the last 50 ms are not trusted.
    expect(t.sources[0]?.buffer?.duration).toBe(4);
    expect(t.sources[0]?.stops).toEqual([expect.closeTo(15.95, 3)]);
    expect(t.gains[1]?.log).toEqual(["set 0 12.000", "set 0 15.900", "ramp 1 15.950"]);
    expect(t.gains[2]?.log).toEqual(["set 1 12.000", "set 1 15.900", "ramp 0 15.950"]);
  });

  it("starts a head that arrives after the plan, and not one that arrives after its time", async () => {
    const early = setup();
    early.exact.prepare("A", early.track);
    early.exact.schedule("A", 12, 0);
    await early.flush();
    expect(early.sources).toHaveLength(1);
    const late = setup();
    late.exact.prepare("A", late.track);
    late.exact.schedule("A", 12, 0);
    late.clock.currentTime = 12;
    await late.flush();
    expect(late.sources).toHaveLength(0);
    expect(late.gains[0]?.log).toEqual([]);
  });

  it.each([
    ["a track with lead-in", {}, { positionMs: 400 }],
    ["a tempo-matched track", {}, { tempoRatio: 1.04 }],
    ["a lighter device tier", { allowed: false }, {}],
    ["switched off", { settings: { headMs: 0 } }, {}],
  ])("reads nothing for %s", (_name, over, track) => {
    const t = setup(over);
    t.exact.prepare("A", { ...t.track, ...track });
    expect(t.reads).not.toHaveBeenCalled();
  });

  it.each<[string, Parameters<typeof setup>[0]]>([
    ["the read is refused", { fetch: () => Promise.reject(new Error("416")) }],
    ["the head is too short to be of use", { decoded: 0.4 }],
  ])("leaves the element alone when %s", async (_name, over) => {
    const t = setup(over);
    t.exact.prepare("A", t.track);
    t.exact.schedule("A", 12, 0);
    await t.flush();
    expect(t.sources).toHaveLength(0);
    expect(t.gains[0]?.log).toEqual([]);
    expect(t.exact.positionMs("A")).toBeNull();
  });

  async function sounding() {
    const t = setup();
    t.exact.prepare("A", t.track);
    await t.flush();
    t.exact.schedule("A", 12, 0);
    const run = () => [...t.intervals.values()].forEach((f) => f());
    const at = (time: number, elementAt: number) => {
      t.clock.currentTime = time;
      t.elements.A.currentTime = elementAt;
      run();
    };
    return { ...t, at };
  }

  it("moves a late element while it is silent, then hands over once it is in step", async () => {
    const t = await sounding();
    t.at(12.2, 0.05);
    expect(t.elements.A.currentTime).toBeCloseTo(0.2, 3);
    expect(t.exact.positionMs("A")).toBeCloseTo(200, 0);
    // The seek took 50 ms: the next one aims that far ahead.
    t.at(12.4, 0.35);
    expect(t.elements.A.currentTime).toBeCloseTo(0.45, 3);
    t.at(12.6, 0.61);
    expect(t.gains[0]?.log.slice(-4)).toEqual(["cancel 12.600", "set 0 12.600", "set 0 12.600", "ramp 1 12.650"]);
    expect(t.sources[0]?.stops.at(-1)).toBeCloseTo(12.65, 3);
    expect(t.exact.positionMs("A")).toBeNull();
    expect(t.intervals.size).toBe(0);
  });

  it("does not compare an element that is not moving, or seek close to the hand-over", async () => {
    const t = await sounding();
    t.at(12.2, 0);
    t.elements.A.seeking = true;
    t.at(12.4, 0.1);
    expect(t.elements.A.currentTime).toBe(0.1);
    t.elements.A.seeking = false;
    t.at(15.2, 1);
    expect(t.elements.A.currentTime).toBe(1);
    // The scheduled hand-over stands.
    expect(t.gains[0]?.log).toHaveLength(3);
    t.at(15.91, 1.2);
    expect(t.intervals.size).toBe(0);
  });

  it.each([
    ["cancel", (e: ExactStart) => e.cancel("A")],
    ["release", (e: ExactStart) => e.release("A")],
    ["close", (e: ExactStart) => e.close()],
  ])("%s stops the source and the timer and opens the gate", async (_name, stop) => {
    const t = await sounding();
    stop(t.exact);
    expect(t.sources[0]?.stops.at(-1)).toBeUndefined();
    expect(t.sources[0]?.disconnected).toBe(true);
    expect(t.intervals.size).toBe(0);
    expect(t.gains[0]?.log.at(-1)).toBe("cancel 0.000");
    expect(t.gains[0]?.gain.value).toBe(1);
  });

  it("keeps the head through a cancel and drops it on release", async () => {
    const t = await sounding();
    t.exact.cancel("A");
    t.exact.schedule("A", 13, 0);
    expect(t.sources).toHaveLength(2);
    t.exact.release("A");
    t.exact.schedule("A", 14, 0);
    expect(t.sources).toHaveLength(2);
  });

  it("aborts the read when the deck is released, and ignores what it still answers", async () => {
    let signal: AbortSignal | null = null;
    let answer: (b: ArrayBuffer) => void = () => undefined;
    const t = setup({ fetch: (_u, _n, s) => ((signal = s), new Promise((resolve) => (answer = resolve))) });
    t.exact.prepare("A", t.track);
    t.exact.close();
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
    answer(new ArrayBuffer(8));
    await t.flush();
    t.exact.schedule("A", 12, 0);
    expect(t.sources).toHaveLength(0);
  });
});

describe("fetchHead", () => {
  const answer = (status: number, size: number) => {
    const seen: { range?: string | null; cancelled: boolean } = { cancelled: false };
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      seen.range = new Headers(init.headers).get("range");
      let sent = 0;
      const body = new ReadableStream<Uint8Array>({
        pull: (c) => (sent < size ? (c.enqueue(new Uint8Array(100).fill(1)), void (sent += 100)) : c.close()),
        cancel: () => void (seen.cancelled = true),
      });
      return Promise.resolve(new Response(body, { status }));
    });
    return seen;
  };

  it("asks for the first bytes and reads no further, even when the whole file is sent", async () => {
    const seen = answer(200, 100_000);
    const head = await fetchHead("u", 250, new AbortController().signal);
    expect(head.byteLength).toBe(250);
    expect(seen).toEqual({ range: "bytes=0-249", cancelled: true });
    vi.unstubAllGlobals();
  });

  it("takes a partial answer, and rejects a refusal", async () => {
    answer(206, 100);
    expect((await fetchHead("u", 250, new AbortController().signal)).byteLength).toBe(100);
    answer(416, 0);
    await expect(fetchHead("u", 250, new AbortController().signal)).rejects.toThrow();
    vi.unstubAllGlobals();
  });
});
