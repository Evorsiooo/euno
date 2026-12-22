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
});
