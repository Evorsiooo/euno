import { describe, expect, it } from "vitest";
import { DeckHost, type AudioContextLike, type DeckElement } from "../../app/features/player/model/deckHost";

const element = (): DeckElement => ({
  src: "", preload: "", currentTime: 0, playbackRate: 1, preservesPitch: false, duration: 0, ended: false,
  play: () => Promise.resolve(), pause: () => undefined, load: () => undefined, removeAttribute: () => undefined, addEventListener: () => undefined,
});

describe("DeckHost.playJingle", () => {
  it("plays at the listener's volume, past the gain that lowers the music", async () => {
    const links: unknown[] = [];
    const made: { gain: { value: number } }[] = [];
    let ended: () => void = () => undefined;
    let stopped = 0;
    const context = {
      currentTime: 0,
      state: "running",
      destination: {},
      resume: () => Promise.resolve(),
      createGain: () => {
        const node = {
          gain: { value: 1, cancelScheduledValues: () => undefined, setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined },
          connect: (next: unknown) => void links.push(next),
        };
        made.push(node);
        return node;
      },
      createMediaElementSource: () => ({ connect: (next: unknown) => ({ connect: () => next }) }),
      addEventListener: () => undefined,
      decodeAudioData: () => Promise.resolve({}),
      createBufferSource: () => ({
        buffer: null,
        connect: () => undefined,
        set onended(run: () => void) {
          ended = run;
        },
        start: () => undefined,
        stop: () => {
          stopped += 1;
          ended();
        },
      }),
    } satisfies AudioContextLike;
    const host = new DeckHost({
      elements: { A: element(), B: element() },
      context,
      timers: { setTimeout: () => 0, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined },
      serverNowUtcMs: () => 0,
      send: () => undefined,
      random: () => 0.5,
      preRollMs: 0,
      rampStepMs: 50,
      canPreservePitch: true,
    });
    host.setVolume(0.6);
    host.setDuck(0.25);
    let done = false;
    const playing = host.playJingle(new ArrayBuffer(4)).then(() => (done = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(made.at(-1)?.gain.value).toBe(0.6);
    // Into the player's own output, which is what goes to the speakers (and what the level meter reads).
    expect(links.at(-1)).toBe(host.output);
    expect(links[0]).toBe(context.destination);
    host.setVolume(0);
    expect(made.at(-1)?.gain.value).toBe(0);
    expect(done).toBe(false);
    host.stopJingles();
    await playing;
    expect(stopped).toBe(1);
    expect(done).toBe(true);
  });
});
