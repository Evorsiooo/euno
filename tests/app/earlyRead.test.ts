import { afterEach, describe, expect, it, vi } from "vitest";
import { takeEarlyRead } from "../../app/entities/session/earlyRead";

const signal = () => new AbortController().signal;
const started = (at: number) => vi.stubGlobal("eunoEarlyReads", { at, answers: { "/api/now-playing": Promise.resolve(new Response("early")) } });

afterEach(() => vi.unstubAllGlobals());

describe("takeEarlyRead", () => {
  it("hands over the answer once, and only for its own address", async () => {
    started(performance.now());
    expect(takeEarlyRead("/api/timeline", signal())).toBeUndefined();
    expect(await (await takeEarlyRead("/api/now-playing", signal()))?.text()).toBe("early");
    expect(takeEarlyRead("/api/now-playing", signal())).toBeUndefined();
  });

  it("leaves an old answer alone", () => {
    started(performance.now() - 60_000);
    expect(takeEarlyRead("/api/now-playing", signal())).toBeUndefined();
  });

  it("stops waiting when the reader's time is up", async () => {
    vi.stubGlobal("eunoEarlyReads", { at: performance.now(), answers: { "/api/now-playing": new Promise<Response>(() => undefined) } });
    const limit = new AbortController();
    const read = takeEarlyRead("/api/now-playing", limit.signal);
    limit.abort();
    await expect(read).rejects.toThrow("timed out");
  });
});
