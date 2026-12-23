import { describe, expect, it } from "vitest";
import { syncServerClock, type ClockReading } from "../../app/features/player/model/clockSync";
import { equalPower } from "../../app/features/player/model/fadeCurve";
import { browserEngine } from "../../app/features/player/model/engine";
import { droppedShare, watchHealth } from "../../app/features/player/model/health";
import { playerSettingsFromAnswer } from "../../app/features/player/model/playerSettings";
import { setPlayerLook } from "../../app/features/player/model/look";
import { QualityControl, storedQuality } from "../../app/features/player/model/quality";
import { keepOneTabPlaying, tabLockName, type OwnedPlayer } from "../../app/features/player/model/tabs";
import type { DeviceHealthSample, LockManagerLike, TierCapabilities } from "../../core";

/** `navigator.locks` with stealing, enough for the tab rule. */
function fakeLocks(): LockManagerLike {
  let steal: (() => void) | null = null;
  return {
    request: (_name, _options, callback) =>
      new Promise((resolve, reject) => {
        steal?.();
        steal = () => reject(Object.assign(new Error("stolen"), { name: "AbortError" }));
        void callback().then(resolve);
      }),
  };
}

function fakePlayer() {
  let wantsPlay = false;
  let listener: () => void = () => undefined;
  const shares: number[] = [];
  const player: OwnedPlayer = {
    subscribe: (next) => {
      listener = next;
      return () => undefined;
    },
    getSnapshot: () => ({ wantsPlay }),
    setFade: (share) => void shares.push(share),
    yieldPlayback: () => set(false),
  };
  function set(next: boolean): void {
    wantsPlay = next;
    listener();
  }
  return { player, set, shares, playing: () => wantsPlay };
}

function clock() {
  let now = 0;
  const running = new Map<number, () => void>();
  let id = 0;
  return {
    monoNow: () => now,
    timers: { setInterval: (run: () => void) => (running.set(++id, run), id), clearInterval: (which: number) => void running.delete(which) },
    pass: (ms: number) => {
      for (let i = 0; i < ms; i += 30) {
        now += 30;
        for (const run of [...running.values()]) run();
      }
    },
  };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("one playing tab", () => {
  it("fades the old tab out and pauses it when another tab presses Play", async () => {
    const locks = fakeLocks();
    const time = clock();
    const join = (tabId: string) => {
      const p = fakePlayer();
      keepOneTabPlaying(p.player, { tabId, channelId: "default", locks, channel: undefined, handoffFadeMs: 300, timers: time.timers, monoNow: time.monoNow });
      return p;
    };
    const first = join("a");
    const second = join("b");
    first.set(true);
    await flush();
    second.set(true);
    await flush();
    expect(first.playing()).toBe(true);
    time.pass(330);
    expect(first.playing()).toBe(false);
    expect(second.playing()).toBe(true);
    expect(first.shares.some((share) => share > 0 && share < 1)).toBe(true);
    expect(first.shares.at(-1)).toBe(1);
  });

  it("fades a newly opened tab in when another one was playing", async () => {
    const time = clock();
    const p = fakePlayer();
    keepOneTabPlaying(p.player, { tabId: "b", channelId: "default", locks: fakeLocks(), channel: undefined, handoffFadeMs: 300, timers: time.timers, monoNow: time.monoNow, heldElsewhere: () => Promise.resolve(true) });
    p.set(true);
    await flush();
    await flush();
    time.pass(330);
    expect(p.shares).toContain(0);
    expect(p.shares.at(-1)).toBe(1);
  });

  it("plays on its own where the browser has no locks", () => {
    const time = clock();
    const p = fakePlayer();
    keepOneTabPlaying(p.player, { tabId: "a", channelId: "default", locks: undefined, channel: undefined, handoffFadeMs: 300, timers: time.timers, monoNow: time.monoNow });
    p.set(true);
    expect(p.playing()).toBe(true);
  });

  it("uses one lock for each station", () => {
    expect(tabLockName("one")).not.toBe(tabLockName("two"));
  });
});

describe("server clock sync", () => {
  it("hands on every answer with the times around it", async () => {
    const trips = [800, 100, 400];
    let now = 0;
    const used: ClockReading[] = [];
    const ok = await syncServerClock({
      samples: 3,
      maxRttMs: 0,
      monoNow: () => now,
      current: () => true,
      read: () => {
        now += trips.shift() ?? 0;
        return Promise.resolve(1_000);
      },
      use: (reading) => used.push(reading),
    });
    expect(ok).toBe(true);
    await flush();
    expect(used.map((r) => r.receivedAtMono - r.sentAtMono)).toEqual([800, 100, 400]);
  });

  it("answers false when every read fails", async () => {
    const ok = await syncServerClock({ samples: 2, maxRttMs: 100, monoNow: () => 0, current: () => true, read: () => Promise.reject(new Error("no")), use: () => undefined });
    expect(ok).toBe(false);
  });
});

describe("browser engine", () => {
  it("knows WebKit under any name on Apple devices, and Firefox", () => {
    expect(browserEngine("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/130 Mobile", 5)).toBe("webkit");
    expect(browserEngine("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15", 0)).toBe("webkit");
    expect(browserEngine("Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0", 0)).toBe("firefox");
    expect(browserEngine("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", 0)).toBe("standard");
  });
});

describe("the player's settings", () => {
  it("takes the drift, clock and tab settings the station saved", () => {
    const read = playerSettingsFromAnswer({
      settings: { driftServo: { deadbandMs: 90 }, clocks: { clientClockSamples: 5, serverMaxRttMs: 700 }, tabOwnership: { handoffFadeMs: 0 } },
    });
    expect(read.machine.driftServo).toEqual({ deadbandMs: 90 });
    expect([read.clockSamples, read.clockMaxRttMs, read.handoffFadeMs]).toEqual([5, 700, 0]);
  });
});

describe("audio quality", () => {
  const strained: DeviceHealthSample = { frameDropRatio: 0.9, audioGlitchCount: 2, eventLoopLagMs: 500 };
  const control = (choice: "auto" | "full" | "lite") => {
    const applied: TierCapabilities[] = [];
    let now = 0;
    const made = new QualityControl({ choice, config: { stepDownSampleCount: 1, stepDownCooldownMs: 0 }, monoNow: () => (now += 1_000), fading: () => false, apply: (tier) => applied.push(tier) });
    return { made, applied };
  };

  it("lightens the mix on a struggling device only when the listener chose Auto", () => {
    const auto = control("auto");
    auto.made.sample(strained);
    auto.made.sample(strained);
    expect(auto.applied.at(-1)?.allowTempoMatch).toBe(false);
    const full = control("full");
    full.made.sample(strained);
    full.made.sample(strained);
    expect(full.applied).toHaveLength(1);
    expect(control("lite").applied[0]?.crossfadeMode).toBe("linear");
  });

  it("remembers the choice and survives a browser that keeps nothing", () => {
    expect(storedQuality({ getItem: () => "lite" })).toBe("lite");
    expect(storedQuality({ getItem: () => "other" })).toBe("auto");
    expect(
      storedQuality({
        getItem: () => {
          throw new Error("no");
        },
      }),
    ).toBe("auto");
  });

  it("counts missed frames and late timers, and leaves a hidden page alone", () => {
    expect(droppedShare([0, 16, 32, 48])).toBe(0);
    expect(droppedShare([0, 16, 64])).toBeCloseTo(0.5);
    expect(droppedShare([0, 16, 32, 36, 52, 68, 84])).toBe(0);
    const seen: DeviceHealthSample[] = [];
    let run: () => void = () => undefined;
    let now = 0;
    let hidden = false;
    watchHealth({ setTimeout: (next) => ((run = next), 1), clearTimeout: () => undefined, requestFrame: undefined, monoNow: () => now, hidden: () => hidden }, () => 1_000, () => 3, (sample) => seen.push(sample));
    now = 1_200;
    run();
    hidden = true;
    run();
    expect(seen[0]).toMatchObject({ eventLoopLagMs: 200, audioGlitchCount: 3 });
    expect(seen[1]?.tabHidden).toBe(true);
  });

  it("fades two tracks so that together they stay as loud as one", () => {
    const up = equalPower(0, 1);
    const down = equalPower(1, 0);
    for (let i = 0; i < up.length; i += 1) expect((up[i] ?? 0) ** 2 + (down[i] ?? 0) ** 2).toBeCloseTo(1);
  });
});

describe("lighter look", () => {
  it("marks the page on every level below full and follows the level at once, also during a fade", () => {
    const seen: string[] = [];
    let now = 0;
    const control = new QualityControl({ choice: "auto", config: { stepDownSampleCount: 1, stepDownCooldownMs: 0 }, monoNow: () => (now += 1_000), fading: () => true, apply: () => undefined, look: (tier) => seen.push(tier) });
    for (let i = 0; i < 3; i += 1) control.sample({ frameDropRatio: 0.9, audioGlitchCount: 0, eventLoopLagMs: 0 });
    expect([...new Set(seen)]).toEqual(["full", "visual_trim", "lightweight_crossfade", "minimal"]);
    const marks: boolean[] = [];
    const root = { toggleAttribute: (_name: string, on: boolean) => marks.push(on) };
    for (const tier of ["visual_trim", "minimal", "full"] as const) setPlayerLook(tier, root);
    expect(marks).toEqual([true, true, false]);
  });
});
