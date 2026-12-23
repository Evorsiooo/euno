/** The tags the Library keeps. Empty text when the file has none. */
export interface Tags {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
}

const NONE: Tags = { title: "", artist: "", album: "" };

export function latin1(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

function decode(bytes: Uint8Array, label: string): string {
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return "";
  }
}

/** Text of an ID3 text frame: the first byte names the encoding. Stops at the first zero (a frame may hold several values). */
function id3Text(body: Uint8Array): string {
  const encoding = body[0];
  const raw = body.subarray(1);
  let text: string;
  if (encoding === 1) {
    const bom = raw[0] === 0xff && raw[1] === 0xfe ? "utf-16le" : "utf-16be";
    text = decode(raw[0] === 0xff || raw[0] === 0xfe ? raw.subarray(2) : raw, bom);
  } else if (encoding === 2) text = decode(raw, "utf-16be");
  else if (encoding === 3) text = decode(raw, "utf-8");
  else text = latin1(raw);
  return (text.split("\0")[0] ?? "").trim();
}

export const syncsafe = (b: Uint8Array, at: number): number => ((b[at] ?? 0) << 21) | ((b[at + 1] ?? 0) << 14) | ((b[at + 2] ?? 0) << 7) | (b[at + 3] ?? 0);
export const be32 = (b: Uint8Array, at: number): number => (((b[at] ?? 0) << 24) | ((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0)) >>> 0;

const ID3_FIELDS: Readonly<Record<string, keyof Tags>> = { TIT2: "title", TPE1: "artist", TALB: "album", TT2: "title", TP1: "artist", TAL: "album" };

/** Size of the frame whose header starts at `at`, for the tag version. */
function frameSize(bytes: Uint8Array, at: number, version: number): number {
  if (version === 2) return ((bytes[at + 3] ?? 0) << 16) | ((bytes[at + 4] ?? 0) << 8) | (bytes[at + 5] ?? 0);
  return version === 4 ? syncsafe(bytes, at + 4) : be32(bytes, at + 4);
}

/** Undoes ID3 "unsynchronisation": a zero written after each 0xFF byte is taken out again. */
function resync(bytes: Uint8Array): Uint8Array {
  return bytes.filter((byte, i) => !(byte === 0 && bytes[i - 1] === 0xff));
}

/** The frames' area of a tag: without the extended header, and resynchronised where the whole tag was (2.2 and 2.3). */
function frameArea(bytes: Uint8Array, version: number): Uint8Array {
  const flags = bytes[5] ?? 0;
  // Bit 6 means "compressed" in 2.2, which no reader can undo.
  if (version === 2 && (flags & 0x40) !== 0) return new Uint8Array();
  let area = bytes.subarray(10, Math.min(bytes.length, 10 + syncsafe(bytes, 6)));
  if (version < 4 && (flags & 0x80) !== 0) area = resync(area);
  if (version > 2 && (flags & 0x40) !== 0) area = area.subarray(version === 4 ? syncsafe(area, 0) : 4 + be32(area, 0));
  return area;
}

/** A frame's content without the bytes its flags add; null when it is compressed or encrypted. */
function frameBody(body: Uint8Array, flags: number, version: number, unsynced: boolean): Uint8Array | null {
  if (version === 2) return body;
  if (version === 3) return (flags & 0xc0) !== 0 ? null : body.subarray((flags & 0x20) !== 0 ? 1 : 0);
  if ((flags & 0x0c) !== 0) return null;
  const extra = ((flags & 0x40) !== 0 ? 1 : 0) + ((flags & 0x01) !== 0 ? 4 : 0);
  const rest = body.subarray(extra);
  return unsynced || (flags & 0x02) !== 0 ? resync(rest) : rest;
}

/** The frames of an ID3v2 tag (2.2, 2.3 or 2.4) at the start of the bytes, in order. Stops at padding or a cut frame. */
export function* id3Frames(bytes: Uint8Array): Generator<{ id: string; body: Uint8Array; version: number }> {
  if (bytes.length < 10 || latin1(bytes.subarray(0, 3)) !== "ID3") return;
  const version = bytes[3] ?? 0;
  const unsynced = ((bytes[5] ?? 0) & 0x80) !== 0;
  const area = frameArea(bytes, version);
  const idLength = version === 2 ? 3 : 4;
  const headLength = version === 2 ? 6 : 10;
  let at = 0;
  while (at + headLength <= area.length && area[at] !== 0) {
    const size = frameSize(area, at, version);
    const bodyAt = at + headLength;
    if (bodyAt + size > area.length) return;
    const body = frameBody(area.subarray(bodyAt, bodyAt + size), area[at + 9] ?? 0, version, unsynced);
    if (body !== null) yield { id: latin1(area.subarray(at, at + idLength)), body, version };
    at = bodyAt + size;
  }
}

/** Reads title, artist and album from an ID3v2 tag at the start of an mp3. */
export function readId3(bytes: Uint8Array): Tags {
  const found = { title: "", artist: "", album: "" };
  for (const frame of id3Frames(bytes)) {
    const key = ID3_FIELDS[frame.id];
    if (key !== undefined && found[key] === "") found[key] = id3Text(frame.body);
  }
  return found;
}

/** The boxes inside `bytes[from, to)`: name and the range of what is inside. */
export function* boxes(bytes: Uint8Array, from: number, to: number): Generator<{ name: string; start: number; end: number }> {
  let at = from;
  while (at + 8 <= to) {
    const size = be32(bytes, at);
    if (size < 8 || at + size > to) return;
    yield { name: latin1(bytes.subarray(at + 4, at + 8)), start: at + 8, end: at + size };
    at += size;
  }
}

export function child(bytes: Uint8Array, from: number, to: number, name: string, skip = 0): { start: number; end: number } | null {
  for (const box of boxes(bytes, from, to)) if (box.name === name) return { start: box.start + skip, end: box.end };
  return null;
}

const MP4_FIELDS: Readonly<Record<string, keyof Tags>> = { "\u00a9nam": "title", "\u00a9ART": "artist", "\u00a9alb": "album" };

/** Reads title, artist and album from the iTunes-style tags of an m4a (moov, udta, meta, ilst). */
export function readMp4(bytes: Uint8Array): Tags {
  const moov = child(bytes, 0, bytes.length, "moov");
  const udta = moov === null ? null : child(bytes, moov.start, moov.end, "udta");
  const meta = udta === null ? null : child(bytes, udta.start, udta.end, "meta", 4);
  const ilst = meta === null ? null : child(bytes, meta.start, meta.end, "ilst");
  if (ilst === null) return NONE;
  const found: { title: string; artist: string; album: string } = { title: "", artist: "", album: "" };
  for (const item of boxes(bytes, ilst.start, ilst.end)) {
    const key = MP4_FIELDS[item.name];
    const data = key === undefined ? null : child(bytes, item.start, item.end, "data", 8);
    if (key !== undefined && data !== null && found[key] === "") found[key] = decode(bytes.subarray(data.start, data.end), "utf-8").trim();
  }
  return found;
}

/** The file name without its folder and extension, used as the title when a file carries none. */
export function titleFromName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).trim();
}
