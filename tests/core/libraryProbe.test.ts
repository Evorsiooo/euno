import { describe, expect, it } from "vitest";
import { audioKindOf, hasAudioStructure, probeAudio, withoutArt, type AudioKind } from "../../core";

const enc = (text: string) => [...new TextEncoder().encode(text)];
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const bytes = (...parts: number[][]) => Uint8Array.from(parts.flat());
const box = (name: string, ...inner: number[][]) => {
  const body = inner.flat();
  return [...be32(8 + body.length), ...[...name].map((c) => c.charCodeAt(0)), ...body];
};
const FRAME = [0xff, 0xfb, 0x90, 0, 1, 2, 3, 4, 5, 6, 7, 8];
const ADTS = [0xff, 0xf1, 0x50, 0x80, 0, 0, 0, 0, 0, 0, 0, 0];
const tag = (...body: number[][]) => {
  const all = body.flat();
  return [...enc("ID3"), 3, 0, 0, 0, 0, (all.length >> 7) & 127, all.length & 127, ...all];
};
const track = (codec: string) => box("trak", box("mdia", box("minf", box("stbl", box("stsd", [0, 0, 0, 0, 0, 0, 0, 1], be32(8), enc(codec))))));
const mp4 = (...codecs: string[]) => bytes(box("ftyp", enc("M4A ")), box("moov", ...codecs.map(track)));

describe("what a chosen file really holds", () => {
  it("takes mp3 by its frame, tagged or not", () => {
    expect(probeAudio(bytes(FRAME))).toBe("mp3");
    expect(probeAudio(bytes(tag([0, 0, 0, 0]), [0, 0], FRAME))).toBe("mp3");
  });
  it("converts raw AAC and other formats, even behind an ID3 tag", () => {
    expect(probeAudio(bytes(ADTS))).toBe("convert");
    expect(audioKindOf(bytes(ADTS))).toBeNull();
    expect(probeAudio(bytes(tag(), enc("fLaC"), [0, 0, 0, 0, 0, 0, 0, 0]))).toBe("convert");
    expect(probeAudio(bytes(tag(), enc("plain text, no sound")))).toBe("unsupported");
  });
  it("judges an MP4 by its tracks", () => {
    expect(probeAudio(mp4("mp4a"))).toBe("m4a");
    expect(probeAudio(mp4("alac"))).toBe("convert");
    expect(probeAudio(mp4("avc1", "mp4a"))).toBe("m4a");
    expect(probeAudio(mp4("avc1"))).toBe("unsupported");
    expect(probeAudio(bytes(box("ftyp", enc("M4A "))))).toBe("m4a");
  });
  it("refuses anything else", () => {
    expect(probeAudio(bytes(enc("MZ not audio")))).toBe("unsupported");
  });
});

describe("the server's look past the first bytes", () => {
  const holds = (kind: AudioKind, file: Uint8Array) => hasAudioStructure(kind, file.length, async (at, length) => file.subarray(at, at + length));
  it("finds the frame after a tag, and the moov box after the sound", async () => {
    expect(await holds("mp3", bytes(tag([0, 0, 0]), FRAME))).toBe(true);
    expect(await holds("m4a", bytes(box("ftyp", enc("M4A ")), box("mdat", [1, 2, 3]), box("moov")))).toBe(true);
  });
  it("refuses a file that only starts right", async () => {
    expect(await holds("mp3", bytes(tag(), enc("not sound at all")))).toBe(false);
    expect(await holds("mp3", bytes(enc("ID3"), [3, 0, 0, 0, 0, 1, 0]))).toBe(false);
    expect(await holds("m4a", bytes(box("ftyp", enc("M4A ")), box("mdat", [1, 2, 3])))).toBe(false);
    expect(await holds("m4a", bytes(box("ftyp", enc("M4A ")), [0, 0, 0, 0], enc("mdat")))).toBe(false);
  });
});

describe("artwork taken out of the stored audio", () => {
  it("drops an mp3 tag that holds a picture, and keeps a tag without one", () => {
    const plain = bytes(tag(enc("TIT2"), be32(2), [0, 0, 0, 65]), FRAME);
    expect(withoutArt(plain)).toBe(plain);
    const arty = bytes(tag(enc("APIC"), be32(2), [0, 0, 0, 1]), FRAME);
    expect([...withoutArt(arty)]).toEqual(FRAME);
  });
  it("removes an m4a's cover and moves the sound's offsets with it", () => {
    const file = (cover: number[][], offset: number) => {
      const covr = cover.length === 0 ? [] : box("covr", ...cover);
      const ilst = box("ilst", box("\u00a9nam", [1]), covr);
      const stco = box("stco", [0, 0, 0, 0], be32(1), be32(offset));
      const moov = box("moov", box("trak", box("mdia", box("minf", box("stbl", stco)))), box("udta", box("meta", [0, 0, 0, 0], ilst)));
      return bytes(box("ftyp", enc("M4A ")), moov, box("mdat", [9, 9, 9]));
    };
    const art = [box("data", [0, 0, 0, 13], [0, 0, 0, 0], [1, 2, 3, 4])];
    const before = file(art, 0);
    const soundAt = before.length - 3;
    const trimmed = withoutArt(file(art, soundAt));
    expect([...trimmed]).toEqual([...file([], soundAt - (before.length - file([], 0).length))]);
  });
});
