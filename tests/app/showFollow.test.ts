import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followShow } from "../../app/features/player/model/showFollow";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const answer = (queueSeq: number, sessionId = "s1") => ({ status: "ok", sessionId, live: true, snapshot: { queueSeq }, nextPollSeconds: 5 });

describe("followShow", () => {
  it("reads the schedule again when the queue moved, once more on the next look, and then only waits", async () => {
    const answers: unknown[] = [answer(0), answer(3), answer(3), answer(3), answer(3, "s2")];
    let asked = 0;
    const refresh = vi.fn();
    const stop = followShow({
      channelId: "default",
      refresh,
      fetch: () => Promise.resolve(new Response(JSON.stringify(answers[Math.min(asked++, answers.length - 1)]))),
    });
    const after = async (looks: number, times: number) => {
      await vi.advanceTimersByTimeAsync(looks === 0 ? 0 : 5_000);
      expect(refresh).toHaveBeenCalledTimes(times);
    };
    await after(0, 0);
    await after(1, 1);
    await after(1, 2);
    await after(1, 2);
    await after(1, 3);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toBe(5);
  });

  it("keeps asking after a failed look", async () => {
    let asked = 0;
    const stop = followShow({
      channelId: "default",
      refresh: () => undefined,
      fetch: () => ((asked += 1), Promise.reject(new Error("down"))),
    });
    await vi.advanceTimersByTimeAsync(31_000);
    expect(asked).toBe(2);
    stop();
  });
});
