import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { makePrepare } from "../../app/features/library-upload/model/browserPrepare";
import { readId3, readMp4, titleFromName } from "../../app/features/library-upload/model/tags";
import type { PreparePool } from "../../app/features/library-upload/model/prepare";

const enc = (text: string) => [...new TextEncoder().encode(text)];
const bytes = (...parts: number[][]) => Uint8Array.from(parts.flat());
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const syncsafe = (n: number) => [(n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127];

function id3Frame(id: string, encoding: number, text: number[], version = 3): number[] {
  const body = [encoding, ...text];
  return [...enc(id), ...(version === 4 ? syncsafe(body.length) : be32(body.length)), 0, 0, ...body];
}
function id3(frames: number[][], version = 3): Uint8Array {
  const all = frames.flat();
  return bytes(enc("ID3"), [version, 0, 0], syncsafe(all.length), all);
}
const box = (name: string, ...inner: number[][]) => {
  const body = inner.flat();
  return [...be32(8 + body.length), ...enc(name), ...body];
};
const item = (name: number[], text: string) => {
  const data = box("data", [0, 0, 0, 1, 0, 0, 0, 0], enc(text));
  return [...be32(8 + data.length), ...name, ...data];
};

describe("ID3 tags", () => {
  it("reads title, artist and album from version 2.3 frames", () => {
    const tag = id3([id3Frame("TIT2", 0, enc("Night Drive")), id3Frame("TPE1", 3, enc("Aya")), id3Frame("TALB", 0, enc("Roads"))]);
    expect(readId3(tag)).toEqual({ title: "Night Drive", artist: "Aya", album: "Roads" });
  });
  it("reads version 2.4 sizes and UTF-16 text with a byte order mark", () => {
    const utf16 = [0xff, 0xfe, ...[..."Été"].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
    expect(readId3(id3([id3Frame("TIT2", 1, utf16, 4)], 4)).title).toBe("Été");
  });
  it("keeps the first value of a frame with several, and stops at padding", () => {
    const tag = bytes([...id3([id3Frame("TIT2", 3, [...enc("One"), 0, ...enc("Two")])])], [0, 0, 0, 0, 0, 0]);
    expect(readId3(tag).title).toBe("One");
  });
  it("gives nothing for no tag, a cut tag or a frame that claims too much", () => {
    expect(readId3(bytes(enc("not a tag at all")))).toEqual({ title: "", artist: "", album: "" });
    expect(readId3(id3([id3Frame("TIT2", 0, enc("Cut"))]).subarray(0, 14)).title).toBe("");
  });
});

describe("m4a tags", () => {
  it("reads iTunes-style tags", () => {
    const ilst = box("ilst", item([0xa9, 0x6e, 0x61, 0x6d], "Morning"), item([0xa9, 0x41, 0x52, 0x54], "Aya"), item([0xa9, 0x61, 0x6c, 0x62], "Roads"));
    const file = bytes(box("ftyp", enc("M4A "), [0, 0, 0, 0]), box("moov", box("udta", box("meta", [0, 0, 0, 0], ilst))));
    expect(readMp4(file)).toEqual({ title: "Morning", artist: "Aya", album: "Roads" });
  });
  it("gives nothing when there are no tags or the boxes are broken", () => {
    expect(readMp4(bytes(box("ftyp", enc("M4A "))))).toEqual({ title: "", artist: "", album: "" });
    expect(readMp4(bytes([0, 0, 0, 200], enc("moov")))).toEqual({ title: "", artist: "", album: "" });
  });
});

describe("ID3 layouts", () => {
  const title = [0, ...enc("Deep")];
  it("skips the extended header of 2.3 and 2.4", () => {
    const frame = id3Frame("TIT2", 0, enc("Deep"));
    const v3 = [...be32(6), 0, 0, 0, 0, 0, 0, ...frame];
    expect(readId3(bytes(enc("ID3"), [3, 0, 0x40], syncsafe(v3.length), v3)).title).toBe("Deep");
    const v4 = [...syncsafe(6), 1, 0, ...id3Frame("TIT2", 0, enc("Deep"), 4)];
    expect(readId3(bytes(enc("ID3"), [4, 0, 0x40], syncsafe(v4.length), v4)).title).toBe("Deep");
  });
  it("undoes unsynchronisation, on the whole tag in 2.3 and per frame in 2.4", () => {
    const utf16 = [1, 0xff, 0x00, 0xfe, 0x41, 0x00];
    const v3 = [...enc("TIT2"), ...be32(utf16.length - 1), 0, 0, ...utf16];
    expect(readId3(bytes(enc("ID3"), [3, 0, 0x80], syncsafe(v3.length), v3)).title).toBe("A");
    const v4 = [...enc("TIT2"), ...syncsafe(utf16.length), 0, 0x02, ...utf16];
    expect(readId3(bytes(enc("ID3"), [4, 0, 0], syncsafe(v4.length), v4)).title).toBe("A");
  });
  it("reads past the length indicator and leaves compressed frames alone", () => {
    const data = [...enc("TIT2"), ...syncsafe(title.length + 4), 0, 0x01, ...syncsafe(title.length), ...title];
    expect(readId3(bytes(enc("ID3"), [4, 0, 0], syncsafe(data.length), data)).title).toBe("Deep");
    const squeezed = [...enc("TIT2"), ...be32(title.length), 0, 0x80, ...title];
    expect(readId3(bytes(enc("ID3"), [3, 0, 0], syncsafe(squeezed.length), squeezed)).title).toBe("");
  });
});

describe("title from the file name", () => {
  it("drops the folder and the extension", () => {
    expect(titleFromName("music/My Song.mp3")).toBe("My Song");
    expect(titleFromName("C:\\a\\b.final.m4a")).toBe("b.final");
    expect(titleFromName(".mp3")).toBe(".mp3");
  });
});

/** A tag followed by the start of an MPEG layer III frame. */
const withSound = (tagged: Uint8Array) => bytes([...tagged], [0xff, 0xfb, 0x90, 0]);

const ANALYSIS = { beatOffsetMs: 40, energy: 0.5, camelotKey: "8A", durationMs: 1234, bpm: 120, bpmConfidence: 0.9, integratedLufs: -14, truePeakDb: -1, cues: { startMs: 0, introMs: 100, outroMs: 1000, endMs: 1234 } };
const pool: PreparePool = { analyze: async () => ANALYSIS, dispose: () => undefined };
const fileOf = (name: string, data: Uint8Array) => new File([data as BlobPart], name);
const never = new AbortController().signal;
const noConvert = async () => {
  throw new Error("not expected to convert");
};

describe("prepare one file", () => {
  it("hashes the bytes, reads the tags and keeps the analysis", async () => {
    const file = fileOf("x.mp3", withSound(id3([id3Frame("TIT2", 0, enc("Night Drive"))])));
    const result = await makePrepare(pool, () => 200, noConvert)(file, never);
    expect(result).toMatchObject({ kind: "mp3", title: "Night Drive", artist: "", durationMs: 1234, bpm: 120, energy: 0.5, camelotKey: "8A", beatOffsetMs: 40, integratedLufs: -14 });
    expect(result.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.body).toBe(file);
  });
  it("reads an mp3 once, and hands the decoder those bytes only after it has used them", async () => {
    const file = fileOf("x.mp3", withSound(id3([id3Frame("TIT2", 0, enc("Once"))])));
    const read = vi.spyOn(file, "arrayBuffer");
    // As the browser's decoder does: the bytes are moved away, so nothing may need them afterwards.
    const taking: PreparePool = {
      analyze: async (_file, _signal, bytes) => {
        expect(bytes?.byteLength).toBeGreaterThan(0);
        structuredClone(bytes, { transfer: [bytes as ArrayBuffer] });
        return ANALYSIS;
      },
      dispose: () => undefined,
    };
    const result = await makePrepare(taking, () => 200, noConvert)(file, never);
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.title).toBe("Once");
    expect(result.hash).toBe(createHash("sha256").update(new Uint8Array(await result.body.arrayBuffer())).digest("hex"));
  });
  it("uses the file name when there is no title, and cuts tags to the admin limit", async () => {
    const long = withSound(id3([id3Frame("TPE1", 0, enc("A".repeat(50)))]));
    const result = await makePrepare(pool, () => 10, noConvert)(fileOf("folder/My Song.mp3", long), never);
    expect(result.title).toBe("My Song");
    expect(result.artist).toBe("A".repeat(10));
  });
  it("accepts an m4a by its first bytes and refuses other formats, whatever the name says", async () => {
    const m4a = bytes(box("ftyp", enc("M4A "), [0, 0, 0, 0]));
    expect((await makePrepare(pool, () => 200, noConvert)(fileOf("a.bin", m4a), never)).kind).toBe("m4a");
    await expect(makePrepare(pool, () => 200, noConvert)(fileOf("a.mp3", bytes(enc("RIFFxxxxAVI "))), never)).rejects.toMatchObject({ code: "unsupported" });
  });
  it("converts wav, flac, ogg and webm to m4a and hashes what will be uploaded", async () => {
    const converted = { body: new Blob(["made"]), cover: null, tags: { title: "From the source", artist: "B", album: "" } };
    const heads = [bytes(enc("RIFFxxxxWAVE")), bytes(enc("fLaC00000000")), bytes(enc("OggS00000000")), new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])];
    for (const head of heads) {
      const result = await makePrepare(pool, () => 200, async () => converted)(fileOf("a.wav", head), never);
      expect(result).toMatchObject({ kind: "m4a", title: "From the source", artist: "B" });
      expect(result.body).toBe(converted.body);
      expect(result.hash).toBe(createHash("sha256").update("made").digest("hex"));
    }
  });
  it("stops when cancelled before it starts analysing", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(makePrepare(pool, () => 200, noConvert)(fileOf("a.mp3", withSound(id3([]))), controller.signal)).rejects.toThrow();
  });
});
