import { afterEach, describe, expect, it, vi } from "vitest";
import * as runtime from "../../app/features/player/model/runtime";
import type { PlayerSources } from "../../app/features/player/model/playbackSession";
import { playerConfigured, resetPlayerForTests } from "../../app/features/player/model/runtime";
import { connectStationPlayer, OFF_AIR_RECHECK_MS, tracksFromAnswer } from "../../app/features/player/model/station";

const answer = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetPlayerForTests();
});

describe("station player reads", () => {
  it("keeps only tracks with a title, and no cover", () => {
    const tracks = tracksFromAnswer({ tracks: { a: { title: "One", artist: 3 }, b: { title: " " }, c: null } });
    expect([...tracks]).toEqual([["a", { title: "One", artist: "", album: "", coverUrl: null }]]);
  });

  it("turns Play off for an empty timeline, looks again later, and stops when told", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => undefined, removeEventListener: () => undefined });
    let items: unknown[] = [];
    const asked: string[] = [];
    const run = vi.fn((input: string | URL | Request) => {
      const path = input as string;
      asked.push(path);
      return Promise.resolve(answer(path.startsWith("/api/timeline") ? { items, tracks: {} } : { settings: {} }));
    });
    const timelineAsks = () => asked.filter((path) => path.startsWith("/api/timeline")).length;
    const stop = connectStationPlayer({ fetch: run, requestTimeoutSeconds: () => 10 });
    await vi.advanceTimersByTimeAsync(0);
    expect(playerConfigured()).toBe(false);
    items = [{}];
    await vi.advanceTimersByTimeAsync(OFF_AIR_RECHECK_MS);
    expect(playerConfigured()).toBe(true);
    expect(timelineAsks()).toBe(2);
    items = [];
    stop();
    await vi.advanceTimersByTimeAsync(OFF_AIR_RECHECK_MS * 3);
    expect(timelineAsks()).toBe(2);
  });

  it("goes on looking after a failed look while off air", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => undefined, removeEventListener: () => undefined });
    let reply = () => answer({ items: [], tracks: {} });
    const run = vi.fn((input: string | URL | Request) => Promise.resolve((input as string).startsWith("/api/timeline") ? reply() : answer({})));
    const stop = connectStationPlayer({ fetch: run, requestTimeoutSeconds: () => 10 });
    await vi.advanceTimersByTimeAsync(0);
    reply = () => new Response("no", { status: 503 });
    await vi.advanceTimersByTimeAsync(OFF_AIR_RECHECK_MS);
    expect(playerConfigured()).toBe(false);
    reply = () => answer({ items: [{}], tracks: {} });
    await vi.advanceTimersByTimeAsync(OFF_AIR_RECHECK_MS * 2);
    expect(playerConfigured()).toBe(true);
    stop();
  });

  it("leaves Play usable when the timeline cannot be read", async () => {
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => undefined, removeEventListener: () => undefined });
    const run = vi.fn(() => Promise.resolve(new Response("no", { status: 500 })));
    const stop = connectStationPlayer({ fetch: run, requestTimeoutSeconds: () => 10 });
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(playerConfigured()).toBe(true);
    stop();
  });

  it("waits twice as long after each look that finds nothing, up to the longest wait, and looks at once when the page shows", async () => {
    vi.useFakeTimers();
    const shown: (() => void)[] = [];
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: (_: string, run: () => void) => shown.push(run), removeEventListener: () => undefined });
    let looks = 0;
    const run = vi.fn((input: string | URL | Request) => {
      const timeline = (input as string).startsWith("/api/timeline");
      if (timeline) looks += 1;
      return Promise.resolve(answer(timeline ? { items: [], tracks: {} } : { settings: { player: { offAirRecheckMs: 10_000, offAirRecheckMaxMs: 30_000 } } }));
    });
    const stop = connectStationPlayer({ fetch: run, requestTimeoutSeconds: () => 10 });
    await vi.advanceTimersByTimeAsync(0);
    for (const wait of [10_000, 20_000, 30_000, 30_000]) {
      const before = looks;
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(looks).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(looks).toBe(before + 1);
    }
    const before = looks;
    for (const listener of shown) listener();
    await vi.advanceTimersByTimeAsync(0);
    expect(looks).toBe(before + 1);
    stop();
  });

  it("asks no more often off air when the player itself keeps asking", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { visibilityState: "hidden", addEventListener: () => undefined, removeEventListener: () => undefined });
    let looks = 0;
    const run = vi.fn((input: string | URL | Request) => {
      const timeline = (input as string).startsWith("/api/timeline");
      if (timeline) looks += 1;
      return Promise.resolve(answer(timeline ? { items: [], tracks: {} } : { settings: {} }));
    });
    let sources: PlayerSources | undefined;
    const configure = runtime.configurePlayer;
    const spy = vi.spyOn(runtime, "configurePlayer").mockImplementation((next) => {
      sources ??= next.sources;
      configure(next);
    });
    const stop = connectStationPlayer({ fetch: run, requestTimeoutSeconds: () => 10 });
    spy.mockRestore();
    const ask = () => sources?.fetchTimeline("default", new AbortController().signal);
    // A hidden page whose player asks every 10 seconds for ten minutes: the waits are 30, 60, 120, 240 seconds.
    for (let second = 0; second < 600; second += 10) {
      await ask();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(looks).toBe(5);
    stop();
  });
});
