import { describe, expect, it, vi } from "vitest";
import { createCohost } from "../../app/features/studio/model/cohost";

const stopped = vi.fn();

function setup(track: object | null = { stop: stopped, addEventListener: () => undefined }) {
  const calls: string[] = [];
  const cohost = createCohost({
    voice: {
      start: () => void calls.push("start"),
      stop: () => void calls.push("stop"),
      setMuted: (muted) => void calls.push(`muted ${muted}`),
      resumeAudio: () => void calls.push("resume"),
    },
    open: () => Promise.resolve(track as unknown as MediaStreamTrack | null),
    mix: { prime: () => undefined, on: (mic) => mic, setMuted: () => false, off: () => void calls.push("off") },
    leave: () => {
      calls.push("leave");
      return Promise.resolve();
    },
  });
  return { cohost, calls };
}

describe("co-hosting", () => {
  it("joins with a microphone, mutes, and gives the place back on leaving", async () => {
    const { cohost, calls } = setup();
    await cohost.join();
    expect(cohost.state()).toEqual({ phase: "in", muted: false, problem: null });
    cohost.toggleMute();
    expect(cohost.state().muted).toBe(true);
    cohost.leave();
    expect(calls).toEqual(["start", "muted true", "resume", "stop", "off", "leave"]);
    expect(stopped).toHaveBeenCalled();
    expect(cohost.state().phase).toBe("out");
  });

  it("stays out without a microphone", async () => {
    const { cohost, calls } = setup(null);
    await cohost.join();
    expect(cohost.state()).toEqual({ phase: "out", muted: false, problem: "mic" });
    expect(calls).toEqual([]);
  });

  it("closes the microphone when taken out, without giving back a place that is gone", async () => {
    const { cohost, calls } = setup();
    await cohost.join();
    cohost.ended("gone");
    expect(cohost.state()).toMatchObject({ phase: "out", problem: "gone" });
    expect(calls).toEqual(["start", "stop", "off"]);
  });
});
