import { afterEach, describe, expect, it, vi } from "vitest";
import { earlyAgeMs, takeEarlyRead } from "../../app/entities/session/earlyRead";

const signal = () => new AbortController().signal;
const started = (arrivedAt?: number) =>
  vi.stubGlobal("eunoEarlyReads", { answers: { "/api/now-playing": Promise.resolve(new Response("early")) }, arrived: { "/api/now-playing": arrivedAt } });

afterEach(() => vi.unstubAllGlobals());

describe("takeEarlyRead", () => {
  it("hands over the answer once, and only for its own address", async () => {
    started(performance.now());
    expect(takeEarlyRead("/api/timeline", signal())).toBeUndefined();
    expect(await (await takeEarlyRead("/api/now-playing", signal()))?.text()).toBe("early");
    expect(takeEarlyRead("/api/now-playing", signal())).toBeUndefined();
  });

  it("leaves an answer that waited too long, unless any age will do", () => {
    started(performance.now() - 60_000);
    expect(takeEarlyRead("/api/now-playing", signal())).toBeUndefined();
    started(performance.now() - 60_000);
    expect(takeEarlyRead("/api/now-playing", signal(), Number.POSITIVE_INFINITY)).toBeDefined();
  });

  it("takes one still on the way, however long ago the page started it", () => {
    vi.stubGlobal("performance", { now: () => 600_000 });
    started(undefined);
    expect(earlyAgeMs("/api/now-playing")).toBe(0);
    expect(takeEarlyRead("/api/now-playing", signal())).toBeDefined();
  });

  it("stops waiting when the reader's time is up", async () => {
    vi.stubGlobal("eunoEarlyReads", { answers: { "/api/now-playing": new Promise<Response>(() => undefined) }, arrived: {} });
    const limit = new AbortController();
    const read = takeEarlyRead("/api/now-playing", limit.signal);
    limit.abort();
    await expect(read).rejects.toThrow("timed out");
  });
});
