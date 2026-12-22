import { be32, boxes, child, frameSize, latin1, syncsafe } from "./tags";

/** The cover picture a file carries, if any (ADR 0002). The server and the upload check the picture itself later. */

const picture = (bytes: Uint8Array, type: string): Blob | null => (bytes.length === 0 ? null : new Blob([new Uint8Array(bytes)], { type }));

/** Past the text that starts at `at` and ends with a zero: one byte wide, or two for the UTF-16 encodings. */
function afterText(body: Uint8Array, at: number, wide: boolean): number {
  const step = wide ? 2 : 1;
  for (let i = at; i + step <= body.length; i += step) {
    if (body[i] === 0 && (!wide || body[i + 1] === 0)) return i + step;
  }
  return body.length;
}

/** An APIC frame (PIC in version 2.2): encoding, type of file, kind of picture, a description, then the bytes. */
function fromFrame(body: Uint8Array, version: number): Blob | null {
  const wide = body[0] === 1 || body[0] === 2;
  const mimeEnd = version === 2 ? 4 : afterText(body, 1, false);
  const named = latin1(body.subarray(1, version === 2 ? 4 : Math.max(1, mimeEnd - 1))).toLowerCase();
  const data = body.subarray(afterText(body, mimeEnd + 1, wide));
  return picture(data, named.includes("png") ? "image/png" : "image/jpeg");
}

export function coverFromId3(bytes: Uint8Array): Blob | null {
  if (bytes.length < 10 || latin1(bytes.subarray(0, 3)) !== "ID3") return null;
  const version = bytes[3] ?? 0;
  const end = Math.min(bytes.length, 10 + syncsafe(bytes, 6));
  const idLength = version === 2 ? 3 : 4;
  const headLength = version === 2 ? 6 : 10;
  let at = 10;
  while (at + headLength <= end && (bytes[at] ?? 0) !== 0) {
    const size = frameSize(bytes, at, version);
    const bodyAt = at + headLength;
    if (bodyAt + size > end) break;
    if (latin1(bytes.subarray(at, at + idLength)) === (version === 2 ? "PIC" : "APIC")) return fromFrame(bytes.subarray(bodyAt, bodyAt + size), version);
    at = bodyAt + size;
  }
  return null;
}

/** The `covr` item of an m4a's iTunes-style tags; its type number 14 means png, otherwise jpeg. */
export function coverFromMp4(bytes: Uint8Array): Blob | null {
  const moov = child(bytes, 0, bytes.length, "moov");
  const udta = moov === null ? null : child(bytes, moov.start, moov.end, "udta");
  const meta = udta === null ? null : child(bytes, udta.start, udta.end, "meta", 4);
  const ilst = meta === null ? null : child(bytes, meta.start, meta.end, "ilst");
  if (ilst === null) return null;
  for (const item of boxes(bytes, ilst.start, ilst.end)) {
    if (item.name !== "covr") continue;
    const data = child(bytes, item.start, item.end, "data");
    if (data === null || data.end - data.start < 8) return null;
    return picture(bytes.subarray(data.start + 8, data.end), be32(bytes, data.start) === 14 ? "image/png" : "image/jpeg");
  }
  return null;
}
