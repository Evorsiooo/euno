/**
 * Takes embedded artwork out of the audio that is stored (ADR 0002): the Library keeps the cover as its own small picture,
 * and listeners should not download it with every play. The sound itself is not touched. A file whose layout is not
 * understood is left as it is. Pure.
 */
import { boxesIn, findBox, id3Length, idText, u32, type Box, type Span } from "./boxes";

/**
 * An mp3 whose ID3 tag holds a picture loses the whole tag: the Library has already read what it keeps, and a player
 * needs none of it.
 */
function stripMp3(bytes: Uint8Array): Uint8Array {
  const length = id3Length(bytes);
  if (length === 0 || length >= bytes.length) return bytes;
  const picture = bytes[3] === 2 ? "PIC" : "APIC";
  const wanted = [...picture].map((letter) => letter.charCodeAt(0));
  const tagged = bytes.subarray(10, length).some((_, i, tag) => wanted.every((code, k) => tag[i + k] === code));
  return tagged ? bytes.subarray(length) : bytes;
}

/** The `covr` item and every box around it, outermost first. */
function coverPath(bytes: Uint8Array): readonly Box[] | null {
  const path: Box[] = [];
  let span: Span = { start: 0, end: bytes.length };
  for (const name of ["moov", "udta", "meta", "ilst", "covr"]) {
    const box = findBox(bytes, span, name);
    if (box === null) return null;
    path.push(box);
    span = { start: box.start + (name === "meta" ? 4 : 0), end: box.end };
  }
  return path;
}

function writeU32(bytes: Uint8Array, at: number, value: number): void {
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(at, value);
}

/** Every chunk offset table: `stco` holds 32-bit offsets, `co64` 64-bit ones. */
function offsetTables(bytes: Uint8Array, moov: Box): readonly Box[] {
  const tables: Box[] = [];
  for (const trak of boxesIn(bytes, moov)) {
    if (trak.name !== "trak") continue;
    const stbl = ["mdia", "minf", "stbl"].reduce<Box | null>((at, name) => (at === null ? null : findBox(bytes, at, name)), trak);
    if (stbl !== null) for (const box of boxesIn(bytes, stbl)) if (box.name === "stco" || box.name === "co64") tables.push(box);
  }
  return tables;
}

/** Moves the offsets that point past the removed bytes back by their length. */
function shiftOffsets(bytes: Uint8Array, table: Box, after: number, by: number): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const wide = table.name === "co64";
  const count = u32(bytes, table.start + 4);
  for (let i = 0; i < count; i += 1) {
    const at = table.start + 8 + i * (wide ? 8 : 4);
    if (at + (wide ? 8 : 4) > table.end) return;
    if (wide) {
      const value = view.getBigUint64(at);
      if (value > BigInt(after)) view.setBigUint64(at, value - BigInt(by));
    } else {
      const value = view.getUint32(at);
      if (value > after) view.setUint32(at, value - by);
    }
  }
}

function stripMp4(bytes: Uint8Array): Uint8Array {
  const path = coverPath(bytes);
  const covr = path?.at(-1);
  const moov = path?.[0];
  if (path === null || covr === undefined || moov === undefined) return bytes;
  const size = covr.end - covr.at;
  const out = new Uint8Array(bytes.length - size);
  out.set(bytes.subarray(0, covr.at), 0);
  out.set(bytes.subarray(covr.end), covr.at);
  for (const box of path.slice(0, -1)) writeU32(out, box.at, box.end - box.at - size);
  // The offset tables sit in the same `moov`, before or after the picture.
  const trimmed = findBox(out, { start: 0, end: out.length }, "moov");
  if (trimmed !== null) for (const table of offsetTables(out, trimmed)) shiftOffsets(out, table, covr.at, size);
  return out;
}

export function withoutArt(bytes: Uint8Array): Uint8Array {
  if (idText(bytes, 4) === "ftyp") return stripMp4(bytes);
  return stripMp3(bytes);
}
