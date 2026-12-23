import { describe, expect, it } from "vitest";
import { declaredSeconds } from "../../core";
import { measureTruePeakDb } from "../../core/prepare";

const enc = (text: string) => [...new TextEncoder().encode(text)];
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => be32(n).reverse();
const box = (name: string, ...inner: number[][]) => {
  const body = inner.flat();
  return [...be32(8 + body.length), ...enc(name), ...body];
};

describe("the length a header gives", () => {
  it("reads it from m4a, wav and flac", () => {
    const m4a = [...box("ftyp", enc("M4A ")), ...box("moov", box("mvhd", [0, 0, 0, 0], be32(0), be32(0), be32(600), be32(1_800)))];
    expect(declaredSeconds(Uint8Array.from(m4a))).toBe(3);
    const fmt = [...enc("fmt "), ...le32(16), 1, 0, 1, 0, ...le32(8_000), ...le32(16_000), 2, 0, 16, 0];
    const wav = [...enc("RIFF"), ...le32(0), ...enc("WAVE"), ...fmt, ...enc("data"), ...le32(32_000), ...new Array<number>(32_000).fill(0)];
    expect(declaredSeconds(Uint8Array.from(wav))).toBe(2);
    const flac = new Uint8Array(26);
    flac.set(enc("fLaC"));
    flac.set([0, 0x3e, 0x80, 0, 0, 0, 0x2a, 0xf8], 18);
    expect(declaredSeconds(flac)).toBe(11);
  });
  it("says nothing where the header does not", () => {
    expect(declaredSeconds(Uint8Array.from([0xff, 0xfb, 0x90, 0]))).toBeNull();
    expect(declaredSeconds(Uint8Array.from(box("ftyp", enc("M4A "))))).toBeNull();
  });
});

describe("true peak", () => {
  it("finds a peak that falls between the samples", () => {
    // A quarter of the sample rate, 45 degrees off: every sample is 3 dB under the wave's real top.
    const wave = Float32Array.from({ length: 2_000 }, (_, i) => 0.5 * Math.sin((Math.PI / 2) * i + Math.PI / 4));
    expect(measureTruePeakDb([wave])).toBeCloseTo(-6.02, 1);
  });
});
