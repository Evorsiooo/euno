import { describe, expect, it, vi } from "vitest";
import { createAirMix } from "../../app/features/studio/model/airMix";
import { padsFor, readJingles, readPadChoice, type Jingle } from "../../app/features/studio/model/pads";

const jingle = (id: string): Jingle => ({ id, title: id, url: `https://cdn.test/${id}` });
const ids = (pads: readonly (Jingle | null)[]) => pads.map((pad) => pad?.id ?? null);

describe("padsFor", () => {
  const library = [jingle("a"), jingle("b"), jingle("c")];

  it("fills unset pads with jingles not chosen elsewhere, and leaves the rest empty", () => {
    expect(ids(padsFor(4, library, []))).toEqual(["a", "b", "c", null]);
    expect(ids(padsFor(3, library, [null, "a"]))).toEqual(["b", "a", "c"]);
  });

  it("keeps an emptied pad empty and frees a pad whose jingle left the Library", () => {
    expect(ids(padsFor(3, library, ["", "gone"]))).toEqual([null, "a", "b"]);
  });

  it("reads a damaged stored choice as no choice", () => {
    expect(readPadChoice({ getItem: () => "{" })).toEqual([]);
    expect(readPadChoice({ getItem: () => '["a",2,null]' })).toEqual(["a", null, null]);
  });
});

describe("readJingles", () => {
  it("reads every page", async () => {
    const send = vi.fn((_method: string, path: string) =>
      Promise.resolve({ status: 200, body: path.includes("after=") ? { tracks: [{ id: "b", title: "B", url: "u2" }], next: null } : { tracks: [{ id: "a", title: "A", url: "u1" }, { id: "x", title: "no address" }], next: "1.x" } }),
    );
    const found = await readJingles("default", new AbortController().signal, send);
    expect(found?.map((item) => item.id)).toEqual(["a", "b"]);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("createAirMix", () => {
  it("sends the microphone as it is when the browser will not run audio", () => {
    const mix = createAirMix(() => ({ state: "suspended", resume: () => Promise.resolve() }) as unknown as AudioContext);
    void mix.prime();
    const track = {} as MediaStreamTrack;
    expect(mix.open(track)).toBe(track);
    expect(mix.setMuted(true)).toBe(false);
    expect(mix.mixed()).toBe(false);
  });

  it("runs speech through the compressor on its way out, and leaves the rest alone", () => {
    const path: string[] = [];
    const node = (name: string, extra: object = {}) => ({ ...extra, connect: (next: { name: string }) => (path.push(`${name}>${next.name}`), next), disconnect: () => undefined, name });
    const param = () => ({ value: 0 });
    const settings = { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() };
    const compressor = node("compressor", settings);
    const out = { name: "out", stream: { getAudioTracks: () => [{} as MediaStreamTrack], getTracks: () => [] } };
    const context = {
      state: "running",
      resume: () => Promise.resolve(),
      createMediaStreamSource: () => node("mic"),
      createGain: () => node("gain", { gain: param() }),
      createMediaStreamDestination: () => out,
      createDynamicsCompressor: () => compressor,
    };
    vi.stubGlobal("MediaStream", class {});
    const mix = createAirMix(() => context as unknown as AudioContext);
    void mix.prime();
    mix.open({} as MediaStreamTrack, { thresholdDb: -20, kneeDb: 6, ratio: 3, attackMs: 10, releaseMs: 250 });
    expect(path).toEqual(["mic>compressor", "compressor>gain", "gain>out", "gain>gain", "gain>out", "gain>out", "gain>out"]);
    expect([settings.threshold.value, settings.ratio.value, settings.attack.value, settings.release.value]).toEqual([-20, 3, 0.01, 0.25]);
    path.length = 0;
    mix.open({} as MediaStreamTrack, null);
    expect(path).toEqual(["mic>gain", "gain>out", "gain>gain", "gain>out", "gain>out", "gain>out"]);
    vi.unstubAllGlobals();
  });

  it("keeps the others in the room for the replay only, across a reopened mix", () => {
    const path: string[] = [];
    let made = 0;
    const node = (name: string) => ({ name, connect: (next: { name: string }) => (path.push(`${name}>${next.name}`), next), disconnect: () => void path.push(`${name} off`), gain: { value: 0 } });
    const out = (name: string) => ({ name, stream: { getAudioTracks: () => [{} as MediaStreamTrack], getTracks: () => [] } });
    const destinations = ["out", "record", "out", "record"];
    const context = {
      state: "running",
      resume: () => Promise.resolve(),
      createMediaStreamSource: () => node((made += 1) % 2 === 1 ? "mic" : "other"),
      createGain: () => node("gain"),
      createMediaStreamDestination: () => out(destinations.shift() ?? "record"),
    };
    vi.stubGlobal("MediaStream", class {});
    const mix = createAirMix(() => context as unknown as AudioContext);
    void mix.prime();
    // Heard before the mix is open: joined to it once it is, and into the gate the replay copy is taken from.
    const gone = mix.hear({} as MediaStreamTrack);
    mix.open({} as MediaStreamTrack);
    expect(path).toEqual(["mic>gain", "gain off", "gain>out", "gain>gain", "gain>record", "gain off", "gain>out", "gain>record", "other>gain"]);
    path.length = 0;
    gone();
    expect(path).toEqual(["other off"]);
    vi.unstubAllGlobals();
  });

  it("mutes before the hold, and each change of hold starts an empty line", () => {
    const path: string[] = [];
    let delays = 0;
    const node = (name: string, extra: object = {}) => ({ ...extra, name, connect: (next: { name: string }) => (path.push(`${name}>${next.name}`), next), disconnect: () => void path.push(`${name} off`) });
    let gains = 0;
    const out = { name: "out", stream: { getAudioTracks: () => [{} as MediaStreamTrack], getTracks: () => [] } };
    const context = {
      state: "running",
      resume: () => Promise.resolve(),
      createMediaStreamSource: () => node("mic"),
      createGain: () => node(["mute", "gate", "pads"][gains++] ?? "gain", { gain: { value: 0 } }),
      createMediaStreamDestination: () => out,
      createDelay: () => node(`delay${(delays += 1)}`, { delayTime: { value: 0 } }),
    };
    vi.stubGlobal("MediaStream", class {});
    const mix = createAirMix(() => context as unknown as AudioContext);
    void mix.prime();
    mix.open({} as MediaStreamTrack);
    path.length = 0;
    mix.delay(8);
    expect(path).toEqual(["mute off", "mute>delay1", "delay1>out", "delay1>gate", "pads off", "pads>delay2", "delay2>out", "delay2>out"]);
    path.length = 0;
    mix.delay(8);
    expect(path).toEqual([]);
    mix.delay(0);
    expect(path).toEqual(["mute off", "delay1 off", "mute>out", "mute>gate", "pads off", "delay2 off", "pads>out", "pads>out"]);
    vi.unstubAllGlobals();
  });
});
