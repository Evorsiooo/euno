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
export function frameSize(bytes: Uint8Array, at: number, version: number): number {
  if (version === 2) return ((bytes[at + 3] ?? 0) << 16) | ((bytes[at + 4] ?? 0) << 8) | (bytes[at + 5] ?? 0);
  return version === 4 ? syncsafe(bytes, at + 4) : be32(bytes, at + 4);
}

/** Reads title, artist and album from an ID3v2 tag at the start of an mp3 (versions 2.2, 2.3 and 2.4). */
export function readId3(bytes: Uint8Array): Tags {
  if (bytes.length < 10 || latin1(bytes.subarray(0, 3)) !== "ID3") return NONE;
  const version = bytes[3] ?? 0;
  const end = Math.min(bytes.length, 10 + syncsafe(bytes, 6));
  const idLength = version === 2 ? 3 : 4;
  const headLength = version === 2 ? 6 : 10;
  const found = { title: "", artist: "", album: "" };
  let at = 10;
  while (at + headLength <= end && (bytes[at] ?? 0) !== 0) {
    const size = frameSize(bytes, at, version);
    const bodyAt = at + headLength;
    if (bodyAt + size > end) break;
    const key = ID3_FIELDS[latin1(bytes.subarray(at, at + idLength))];
    if (key !== undefined && found[key] === "") found[key] = id3Text(bytes.subarray(bodyAt, bodyAt + size));
    at = bodyAt + size;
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
