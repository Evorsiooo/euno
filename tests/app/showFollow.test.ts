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

  it("hands over each new pad press once, and none from before it arrived", async () => {
    const press = (seq: number, url: string, onVoice?: boolean) => ({ seq, type: "soundboard.trigger", payload: { url, ...(onVoice === undefined ? {} : { onVoice }) } });
    const at = (lastSeq: number, commands: unknown[], sessionId = "s1") => ({ ...answer(0, sessionId), lastSeq, commands });
    const answers = [at(2, [press(2, "old")]), at(3, [press(2, "old"), press(3, "u3", true)]), at(3, [press(3, "u3", true)]), at(5, [press(4, "u4"), { seq: 5, type: "autodj.skip", payload: {} }, press(6, "u6")]), at(3, [press(3, "u3", true)]), at(1, [press(1, "next-show")], "s2")];
    let asked = 0;
    const onPad = vi.fn();
    const stop = followShow({
      channelId: "default",
      refresh: () => undefined,
      onPad,
      fetch: () => Promise.resolve(new Response(JSON.stringify(answers[Math.min(asked++, answers.length - 1)]))),
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onPad.mock.calls).toEqual([[{ url: "u3", onVoice: true }], [{ url: "u4", onVoice: false }], [{ url: "u6", onVoice: false }], [{ url: "next-show", onVoice: false }]]);
    stop();
  });

  it("does not play what was pressed while the listener was away", async () => {
    const press = (seq: number) => ({ seq, type: "soundboard.trigger", payload: { url: `u${seq}` } });
    const at = (lastSeq: number) => ({ ...answer(0, "s1"), lastSeq, nextPollSeconds: 5, commands: Array.from({ length: lastSeq }, (_, i) => press(i + 1)) });
    let asked = 0;
    let lastSeq = 1;
    let online = true;
    const onPad = vi.fn();
    const stop = followShow({
      channelId: "default",
      refresh: () => undefined,
      onPad,
      fetch: () => {
        asked += 1;
        return online ? Promise.resolve(new Response(JSON.stringify(at(lastSeq)))) : Promise.reject(new Error("offline"));
      },
    });
    await vi.advanceTimersByTimeAsync(1_000);
    online = false;
    await vi.advanceTimersByTimeAsync(10_000);
    lastSeq = 4;
    online = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onPad).not.toHaveBeenCalled();
    lastSeq = 5;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onPad.mock.calls).toEqual([[{ url: "u5", onVoice: false }]]);
    expect(asked).toBeGreaterThan(3);
    stop();
  });

  it("asks less and less often off air, and at the server's pace again once on air", async () => {
    let asked = 0;
    let offAir = true;
    const stop = followShow({
      channelId: "default",
      refresh: () => undefined,
      offAirLongestMs: () => (offAir ? 600_000 : null),
      fetch: () => ((asked += 1), Promise.resolve(new Response(JSON.stringify({ status: "none", nextPollSeconds: 60 })))),
    });
    // Looks at 0, 1, 3, 7 and 15 minutes, then every 10 minutes.
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(asked).toBe(5);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(asked).toBe(6);
    offAir = false;
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(asked).toBe(9);
    stop();
  });
});
