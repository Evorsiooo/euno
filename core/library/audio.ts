/**
 * What the Library stores and how an upload is checked (ADR 0002): only `.mp3` and `.m4a`. The type of a file is judged
 * from its first bytes, never from its name or the type the browser claims.
 */

export type AudioKind = "mp3" | "m4a";

/** The content type a stored file of each kind carries. */
export const AUDIO_CONTENT_TYPES: Readonly<Record<AudioKind, string>> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
};

/** How many leading bytes `audioKindOf` needs. */
export const AUDIO_HEAD_BYTES = 12;

export function audioKindOfContentType(contentType: string): AudioKind | null {
  return (Object.keys(AUDIO_CONTENT_TYPES) as AudioKind[]).find((kind) => AUDIO_CONTENT_TYPES[kind] === contentType) ?? null;
}

/**
 * The kind of audio the leading bytes show, or null. mp3: an ID3 tag, or an MPEG layer III frame header.
 * m4a: an MP4 `ftyp` box at byte 4. A match says the file starts like that kind, not that all of it plays.
 */
export function audioKindOf(head: Uint8Array): AudioKind | null {
  const at = (index: number): number => head[index] ?? -1;
  const id3 = at(0) === 0x49 && at(1) === 0x44 && at(2) === 0x33;
  // Layer III only: AAC in its raw (ADTS) form starts with the same sync bits and is not an mp3.
  const frame = at(0) === 0xff && (at(1) & 0xe0) === 0xe0 && (at(1) & 0x06) === 0x02;
  if (id3 || frame) return "mp3";
  const ftyp = at(4) === 0x66 && at(5) === 0x74 && at(6) === 0x79 && at(7) === 0x70;
  return ftyp ? "m4a" : null;
}

/**
 * Whether the leading bytes show a format the Admin browser converts to m4a before upload (ADR 0002): WAV, FLAC, Ogg
 * (Vorbis or Opus) or WebM.
 */
export function isConvertibleAudio(head: Uint8Array): boolean {
  const starts = (at: number, text: string): boolean => [...text].every((letter, index) => head[at + index] === letter.charCodeAt(0));
  const webm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  return (starts(0, "RIFF") && starts(8, "WAVE")) || starts(0, "fLaC") || starts(0, "OggS") || webm;
}

/** The object key of a stored file: by content hash, so the same bytes are stored once. */
export function audioObjectKey(hash: string, kind: AudioKind): string {
  return `audio/${hash.slice(0, 2)}/${hash}.${kind}`;
}

/** The hash back out of a key made by `audioObjectKey`, or null. */
export function hashOfAudioKey(key: string): string | null {
  const match = /^audio\/[0-9a-f]{2}\/([0-9a-f]{64})\.(?:mp3|m4a)$/.exec(key);
  return match?.[1] ?? null;
}

export const SHA256_HEX = /^[0-9a-f]{64}$/;
