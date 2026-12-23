/**
 * How long a file says it plays, from its header, so a track over the length limit can be refused before the browser
 * decodes all of it into memory. Null when the header does not say (mp3 without a frame count, Ogg, WebM). Pure.
 */
import { findBox, idText, u32 } from "./boxes";

const little = (b: Uint8Array, at: number): number => (((b[at + 3] ?? 0) << 24) | ((b[at + 2] ?? 0) << 16) | ((b[at + 1] ?? 0) << 8) | (b[at] ?? 0)) >>> 0;

/** The movie header: a time scale and a length in that scale (64-bit in version 1). */
function mp4Seconds(bytes: Uint8Array): number | null {
  const moov = findBox(bytes, { start: 0, end: bytes.length }, "moov");
  const mvhd = moov === null ? null : findBox(bytes, moov, "mvhd");
  if (mvhd === null) return null;
  const wide = bytes[mvhd.start] === 1;
  const scale = u32(bytes, mvhd.start + (wide ? 20 : 12));
  const length = wide ? u32(bytes, mvhd.start + 24) * 2 ** 32 + u32(bytes, mvhd.start + 28) : u32(bytes, mvhd.start + 16);
  return scale > 0 && length > 0 ? length / scale : null;
}

/** The sound's size over its bytes per second, from the `fmt ` and `data` chunks. */
function wavSeconds(bytes: Uint8Array): number | null {
  let perSecond = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = little(bytes, at + 4);
    if (idText(bytes, at) === "fmt ") perSecond = little(bytes, at + 16);
    if (idText(bytes, at) === "data") return perSecond > 0 ? Math.min(size, bytes.length - at - 8) / perSecond : null;
    at += 8 + size + (size % 2);
  }
  return null;
}

/** STREAMINFO: a 20-bit sample rate and a 36-bit sample count. */
function flacSeconds(bytes: Uint8Array): number | null {
  const rate = (u32(bytes, 18) >>> 12) >>> 0;
  const samples = (u32(bytes, 18) & 0x0f) * 2 ** 32 + u32(bytes, 22);
  return rate > 0 && samples > 0 ? samples / rate : null;
}

export function declaredSeconds(bytes: Uint8Array): number | null {
  if (idText(bytes, 4) === "ftyp") return mp4Seconds(bytes);
  if (idText(bytes, 0) === "RIFF" && idText(bytes, 8) === "WAVE") return wavSeconds(bytes);
  return idText(bytes, 0) === "fLaC" ? flacSeconds(bytes) : null;
}
