/**
 * What a chosen file really holds (ADR 0002, "container probing"), judged from its bytes: whether it can go up as it is,
 * must be converted, or cannot be used. Pure.
 */
import { isConvertibleAudio, type AudioKind } from "./audio";
import { boxesIn, findBox, idText, id3Length, u32 } from "./boxes";

export type Probe = "mp3" | "m4a" | "convert" | "unsupported";

/** MPEG audio layer III: eleven sync bits and the layer bits 01. ADTS AAC shares the sync but has layer 00. */
export function isMp3Frame(bytes: Uint8Array, at: number): boolean {
  const second = bytes[at + 1] ?? 0;
  return bytes[at] === 0xff && (second & 0xe0) === 0xe0 && (second & 0x06) === 0x02;
}

const isAdts = (bytes: Uint8Array): boolean => bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xf6) === 0xf0;

/** The codecs of an MP4's tracks, from the sample descriptions. Empty when there is no readable `moov`. */
function mp4Codecs(bytes: Uint8Array): readonly string[] {
  const moov = findBox(bytes, { start: 0, end: bytes.length }, "moov");
  if (moov === null) return [];
  const codecs: string[] = [];
  for (const trak of boxesIn(bytes, moov)) {
    if (trak.name !== "trak") continue;
    const stsd = ["mdia", "minf", "stbl", "stsd"].reduce<{ start: number; end: number } | null>((at, name) => (at === null ? null : findBox(bytes, at, name)), trak);
    // Version and flags, the entry count, then the first entry's size and four-letter codec.
    if (stsd !== null && stsd.start + 16 <= stsd.end) codecs.push(idText(bytes, stsd.start + 12));
  }
  return codecs;
}

/** AAC goes up as it is; other audio in an MP4 (lossless) is converted; a file with no audio track is refused. */
function probeMp4(bytes: Uint8Array): Probe {
  const codecs = mp4Codecs(bytes);
  if (codecs.length === 0 || codecs.includes("mp4a")) return "m4a";
  return codecs.some((codec) => codec === "alac" || codec === "fLaC" || codec === "Opus") ? "convert" : "unsupported";
}

/** How far past an ID3 tag the first frame is looked for: some files hold padding or leftovers there. */
const FRAME_SEARCH_BYTES = 4096;

function hasFrame(bytes: Uint8Array, from: number): boolean {
  const end = Math.min(bytes.length, from + FRAME_SEARCH_BYTES);
  for (let at = from; at < end; at += 1) if (isMp3Frame(bytes, at)) return true;
  return false;
}

/** After an ID3 tag (and any zero padding) comes either mp3 frames or another format that was tagged the same way. */
function probeTagged(bytes: Uint8Array): Probe {
  let at = id3Length(bytes);
  while (at < bytes.length && bytes[at] === 0) at += 1;
  if (isConvertibleAudio(bytes.subarray(at, at + 12)) || isAdts(bytes.subarray(at))) return "convert";
  return hasFrame(bytes, at) ? "mp3" : "unsupported";
}

export function probeAudio(bytes: Uint8Array): Probe {
  if (idText(bytes, 0).startsWith("ID3")) return probeTagged(bytes);
  if (isMp3Frame(bytes, 0)) return "mp3";
  if (idText(bytes, 4) === "ftyp") return probeMp4(bytes);
  if (isAdts(bytes)) return "convert";
  return isConvertibleAudio(bytes.subarray(0, 12)) ? "convert" : "unsupported";
}

/** Reads `length` bytes of a stored file from `at`; shorter at the end of the file. */
export type ReadAt = (at: number, length: number) => Promise<Uint8Array>;

/** How many top-level boxes are walked to reach `moov`. */
const MAX_TOP_BOXES = 16;

async function mp3Holds(totalBytes: number, read: ReadAt): Promise<boolean> {
  const head = await read(0, 10);
  if (isMp3Frame(head, 0)) return true;
  const after = id3Length(head);
  if (after === 0 || after >= totalBytes) return false;
  const next = await read(after, Math.min(FRAME_SEARCH_BYTES, totalBytes - after));
  return hasFrame(next, 0);
}

async function mp4Holds(totalBytes: number, read: ReadAt): Promise<boolean> {
  let at = 0;
  for (let box = 0; box < MAX_TOP_BOXES && at + 8 <= totalBytes; box += 1) {
    const head = await read(at, Math.min(16, totalBytes - at));
    if (idText(head, 4) === "moov") return true;
    // Size 1: a 64-bit size follows the name. Size 0 (to the end) or anything too small ends the walk.
    const size = u32(head, 0) === 1 ? u32(head, 8) * 2 ** 32 + u32(head, 12) : u32(head, 0);
    if (size < 8) return false;
    at += size;
  }
  return false;
}

/**
 * The server's own look past the first bytes of an uploaded file: an mp3 has a frame where the sound should start, an m4a
 * has the `moov` box that describes its tracks. It reads a few small ranges, never the whole file.
 */
export function hasAudioStructure(kind: AudioKind, totalBytes: number, read: ReadAt): Promise<boolean> {
  return kind === "mp3" ? mp3Holds(totalBytes, read) : mp4Holds(totalBytes, read);
}
