import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseOutput, followOutput, onOutputLost, outputLost, pickable, resetOutputsForTests, type Output } from "../../app/entities/output/output";
import { levelFrom } from "../../app/features/player/model/level";

const out = (deviceId: string, groupId: string): Output => ({ deviceId, groupId, label: deviceId });
const speakers = out("spk", "g1");
const phones = out("hp", "g2");
const playingToPhones = [out("default", "g2"), speakers, phones];

afterEach(() => {
  resetOutputsForTests();
  vi.unstubAllGlobals();
});

describe("which outputs can be picked", () => {
  it("leaves out the browser's aliases", () => {
    expect(pickable([out("default", "g2"), out("communications", "g2"), phones])).toEqual([phones]);
  });
});

describe("whether the output in use is gone", () => {
  it("is when the system's device goes, and the default moves to another", () => {
    expect(outputLost(playingToPhones, [out("default", "g1"), speakers], "")).toBe(true);
  });
  it("is not when another device goes, or one arrives", () => {
    expect(outputLost(playingToPhones, [out("default", "g2"), phones], "")).toBe(false);
    expect(outputLost([out("default", "g1"), speakers], playingToPhones, "")).toBe(false);
  });
  it("follows the chosen device when there is one", () => {
    expect(outputLost(playingToPhones, [out("default", "g1"), speakers], "hp")).toBe(true);
    expect(outputLost(playingToPhones, [out("default", "g2"), phones], "hp")).toBe(false);
  });
  it("cannot be told when the names vanish, or the system's device was never listed", () => {
    expect(outputLost(playingToPhones, [], "")).toBe(false);
    expect(outputLost(playingToPhones, [], "hp")).toBe(false);
    expect(outputLost([out("default", "g9"), speakers], [out("default", "g9"), speakers], "")).toBe(false);
    expect(outputLost([speakers, phones], [speakers], "")).toBe(false);
  });
  it("still sees the system's device go when the chosen one was not there this time", () => {
    expect(outputLost(playingToPhones, [out("default", "g1"), speakers], "usb")).toBe(true);
  });
  it("cannot be told where the browser names nothing", () => {
    expect(outputLost([], [], "")).toBe(false);
  });
});

describe("following the chosen output", () => {
  const devices = (list: readonly Output[]) => list.map((device) => ({ ...device, kind: "audiooutput" }));
  function browser(list: () => readonly Output[]) {
    const handlers: (() => void)[] = [];
    vi.stubGlobal("navigator", { mediaDevices: { enumerateDevices: async () => devices(list()), addEventListener: (_: string, run: () => void) => handlers.push(run) } });
    return () => handlers.forEach((run) => run());
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("moves every sound to the chosen device, and back and tells the player when it is pulled out", async () => {
    let list: readonly Output[] = playingToPhones;
    const change = browser(() => list);
    const moved: string[] = [];
    let pauses = 0;
    followOutput({ setSinkId: async (id) => void moved.push(id) });
    onOutputLost(() => (pauses += 1));
    await settle();
    chooseOutput("hp");
    expect(moved).toEqual(["hp"]);
    list = [out("default", "g1"), speakers];
    change();
    await settle();
    expect(pauses).toBe(1);
    expect(moved).toEqual(["hp", ""]);
  });

  it("moves to the kept choice when it is plugged in", async () => {
    let list: readonly Output[] = [out("default", "g1"), speakers];
    const change = browser(() => list);
    const moved: string[] = [];
    chooseOutput("hp");
    followOutput({ setSinkId: async (id) => void moved.push(id) });
    await settle();
    list = playingToPhones;
    change();
    await settle();
    expect(moved).toEqual(["hp", "hp"]);
  });

  it("does nothing with a sound that cannot be moved", () => {
    expect(() => followOutput({})()).not.toThrow();
  });
});

describe("the level meter's number", () => {
  const meter = (amplitude: number) => ({ fftSize: 4, getFloatTimeDomainData: (into: Float32Array) => void into.fill(amplitude) });
  it("spans the top 60 dB, and says nothing without a meter", () => {
    expect(levelFrom(null)).toBeNull();
    expect(levelFrom(meter(0))).toBe(0);
    expect(levelFrom(meter(1))).toBe(100);
    expect(levelFrom(meter(10 ** (-30 / 20)))).toBe(50);
  });
});
