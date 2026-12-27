import { afterEach, describe, expect, it, vi } from "vitest";
import { createNodeLater } from "../../hosts/node/later";

describe("the Node host's timer", () => {
  afterEach(() => void vi.useRealTimers());

  it("runs again for as long as the task asks, and only the latest time counts", async () => {
    vi.useFakeTimers();
    const later = createNodeLater(() => undefined);
    const answers: (number | null)[] = [2, null];
    const task = vi.fn(() => Promise.resolve(answers.shift() ?? null));
    later.runs(task);
    await later.in(10);
    await later.in(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(task).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("logs a task that fails, and does nothing once stopped", async () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const later = createNodeLater(log);
    const task = vi.fn(() => Promise.reject(new Error("database away")));
    later.runs(task);
    await later.in(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toHaveBeenCalledWith("background work failed: database away");
    await later.in(1);
    later.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(task).toHaveBeenCalledTimes(1);
  });
});
