import { describe, expect, it } from "vitest";
import { coverFromId3, coverFromMp4 } from "../../app/features/library-upload/model/cover";

const text = (value: string) => [...value].map((c) => c.charCodeAt(0));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const PIXELS = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3];

function id3(name: string, body: number[]): Uint8Array {
  const frame = [...text(name), ...be32(body.length), 0, 0, ...body];
  return Uint8Array.from([...text("ID3"), 3, 0, 0, 0, 0, 0, frame.length, ...frame]);
}
const box = (name: string, ...parts: number[][]): number[] => {
  const inside = parts.flat();
  return [...be32(inside.length + 8), ...text(name), ...inside];
};
const bytesOf = async (blob: Blob | null) => [...new Uint8Array(await blob!.arrayBuffer())];

describe("cover pictures in audio files", () => {
  it("reads an mp3 APIC frame with a plain or a UTF-16 description", async () => {
    const plain = coverFromId3(id3("APIC", [0, ...text("image/png"), 0, 3, ...text("front"), 0, ...PIXELS]));
    expect(plain?.type).toBe("image/png");
    expect(await bytesOf(plain)).toEqual(PIXELS);
    const wide = coverFromId3(id3("APIC", [1, ...text("image/jpeg"), 0, 3, 0xff, 0xfe, 65, 0, 0, 0, ...PIXELS]));
    expect(wide?.type).toBe("image/jpeg");
    expect(await bytesOf(wide)).toEqual(PIXELS);
  });

  it("reads an m4a covr item", async () => {
    const file = box("moov", box("udta", box("meta", [0, 0, 0, 0], box("ilst", box("covr", box("data", be32(14), be32(0), PIXELS))))));
    const cover = coverFromMp4(Uint8Array.from(file));
    expect(cover?.type).toBe("image/png");
    expect(await bytesOf(cover)).toEqual(PIXELS);
  });

  it("gives nothing for a file without one, or a cut-off one", () => {
    expect(coverFromId3(id3("TIT2", [0, 65]))).toBeNull();
    expect(coverFromId3(id3("APIC", [0]))).toBeNull();
    expect(coverFromId3(Uint8Array.from([1, 2, 3]))).toBeNull();
    expect(coverFromMp4(Uint8Array.from(box("moov")))).toBeNull();
  });
});
