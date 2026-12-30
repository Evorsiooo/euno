import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const answer = (name: string) => new Response(JSON.stringify({ settings: { station: { name, tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 } } }), { status: 200 });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function fresh() {
  vi.resetModules();
  return import("../../app/entities/station/station");
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("the shared station read", () => {
  it("reads once however many screens subscribe, and tells them", async () => {
    const fetcher = vi.fn(async () => answer("Radio Test"));
    vi.stubGlobal("fetch", fetcher);
    const store = await fresh();
    const first = vi.fn();
    const second = vi.fn();
    store.subscribeStation(first);
    store.subscribeStation(second);
    await tick();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(store.currentStation().name).toBe("Radio Test");
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
  });

  it("takes over the read the page started, once", async () => {
    const fetcher = vi.fn(async () => answer("Read again"));
    vi.stubGlobal("fetch", fetcher);
    vi.stubGlobal("eunoEarlyReads", { at: performance.now(), answers: { "/api/station-settings": Promise.resolve(answer("Started early")) } });
    const store = await fresh();
    store.subscribeStation(() => undefined);
    await tick();
    expect(fetcher).not.toHaveBeenCalled();
    expect(store.currentStation().name).toBe("Started early");
    store.refreshStation();
    await tick();
    expect(store.currentStation().name).toBe("Read again");
  });

  it("keeps the starting values on a bad status, bad JSON or a lost connection", async () => {
    for (const reply of [async () => new Response("", { status: 500 }), async () => new Response("not json", { status: 200 }), async () => Promise.reject(new Error("offline"))]) {
      vi.stubGlobal("fetch", vi.fn(reply));
      const store = await fresh();
      store.subscribeStation(() => undefined);
      await tick();
      expect(store.currentStation()).toEqual(store.STATION_FALLBACK);
    }
  });

  it("reads again past the browser's stored answer after a save, and an older read never wins", async () => {
    let release: (r: Response) => void = () => undefined;
    const fetcher = vi.fn((_url: string, init?: RequestInit) =>
      init?.cache === "reload" ? Promise.resolve(answer("New name")) : new Promise<Response>((resolve) => (release = resolve)),
    );
    vi.stubGlobal("fetch", fetcher);
    const store = await fresh();
    store.subscribeStation(() => undefined);
    store.refreshStation();
    await tick();
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ cache: "reload" });
    expect(fetcher.mock.calls[0]?.[1]?.cache).toBeUndefined();
    expect(store.currentStation().name).toBe("New name");
    release(answer("Old name"));
    await tick();
    expect(store.currentStation().name).toBe("New name");
  });

  it("gives up on a read that never answers once the time limit has passed", async () => {
    vi.useFakeTimers();
    const aborted = vi.fn();
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => { aborted(); reject(new Error("aborted")); })));
    const store = await fresh();
    store.subscribeStation(() => undefined);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(aborted).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(aborted).toHaveBeenCalledTimes(1);
    expect(store.currentStation()).toEqual(store.STATION_FALLBACK);
  });
});
