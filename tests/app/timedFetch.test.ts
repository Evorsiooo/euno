import { afterEach, describe, expect, it, vi } from "vitest";
import { timedFetch } from "../../app/entities/session/timedFetch";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A server that never answers: the request ends only when it is cancelled. */
const silent = () =>
  vi.fn((_input: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted")))));

describe("timedFetch", () => {
  it("gives up after the limit without cancelling the caller's signal", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", silent());
    const caller = new AbortController();
    const reply = timedFetch("/x", { signal: caller.signal }, 5);
    const failed = expect(reply).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(5_000);
    await failed;
    expect(caller.signal.aborted).toBe(false);
  });

  it("is still cancelled by the caller", async () => {
    vi.stubGlobal("fetch", silent());
    const caller = new AbortController();
    const reply = timedFetch("/x", { signal: caller.signal }, 60);
    caller.abort();
    await expect(reply).rejects.toThrow("aborted");
  });
});
