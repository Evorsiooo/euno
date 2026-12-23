import { cleanTags, probeAudio, withoutArt, type AudioKind } from "../../../../core";
import { readId3, readMp4, titleFromName } from "./tags";
import { coverFromId3, coverFromMp4 } from "./cover";
import { PrepareError, type PreparePool } from "./prepare";
import type { Convert } from "./convert";
import type { PrepareFile } from "./types";

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** "mp3" or "m4a" for a file that goes up as it is, null for one to convert; anything else is refused. */
function acceptedKind(bytes: ArrayBuffer): AudioKind | null {
  const probe = probeAudio(new Uint8Array(bytes));
  if (probe === "unsupported") throw new PrepareError("unsupported");
  return probe === "convert" ? null : probe;
}

/** Cuts a tag to the admin length without leaving half of a character that takes two units (an emoji). */
const fitter = (limit: number) => (text: string): string => text.slice(0, limit).replace(/[\ud800-\udbff]$/, "");

/** The tags and cover picture of a file that is uploaded as it is. */
function ownMetadata(kind: AudioKind | null, bytes: Uint8Array) {
  return kind === "mp3" ? { tags: readId3(bytes), cover: coverFromId3(bytes) } : { tags: readMp4(bytes), cover: coverFromMp4(bytes) };
}

/** The album a public catalog gives for a title and artist, or null. */
export type AlbumLookup = (title: string, artist: string, signal: AbortSignal) => Promise<string | null>;

/** A file uploaded as it is, minus its embedded artwork (the cover is kept separately). */
function storedBytes(file: Blob, bytes: Uint8Array): { body: Blob; stored: BufferSource } {
  const stored = withoutArt(bytes) as Uint8Array<ArrayBuffer>;
  return { body: stored === bytes ? file : new Blob([stored], { type: file.type }), stored };
}

const sha256 = async (bytes: BufferSource): Promise<string> => hex(await crypto.subtle.digest("SHA-256", bytes));

/** What an mp3 or m4a needs from its bytes. Done before they go to the decoder, which takes them over. */
async function readOwn(file: Blob, kind: AudioKind, bytes: ArrayBuffer) {
  // Read before the artwork is taken out of the bytes that are stored.
  const metadata = ownMetadata(kind, new Uint8Array(bytes));
  const { body, stored } = storedBytes(file, new Uint8Array(bytes));
  return { ...metadata, body, hash: await sha256(stored) };
}

async function readConverted(convert: Convert, file: Blob) {
  const { body, tags, cover } = await convert(file);
  return { body, tags, cover, hash: await sha256(await body.arrayBuffer()) };
}

/**
 * Turns one chosen file into what the queue uploads. mp3 and m4a go as they are (never re-encoded); WAV, FLAC, Ogg and
 * WebM are converted to m4a here in the browser (ADR 0002). The type is judged from the content; anything else is
 * refused. The tags come from the file, the title from the file name when the file has none. An mp3 or m4a is read
 * from the device once; only a file whose artwork had to be taken out has a second copy while it is measured.
 */
export function makePrepare(pool: PreparePool, maxTagLength: () => number, convert: Convert, albumOf?: AlbumLookup): PrepareFile {
  return async (file, signal) => {
    const bytes = await file.arrayBuffer();
    if (signal.aborted) throw new PrepareError("cancelled");
    const own = acceptedKind(bytes);
    const kept = own === null ? null : await readOwn(file, own, bytes);
    // Analysed before converting: it refuses a track that is too long before any time goes into that.
    const analysis = await pool.analyze(file, signal, bytes);
    const { tags, cover, body, hash } = kept ?? (await readConverted(convert, file));
    if (signal.aborted) throw new PrepareError("cancelled");
    const fit = fitter(maxTagLength());
    const named = cleanTags(tags, titleFromName(file.name));
    // Only a missing album is looked up, and what the file says is never replaced.
    const album = named.album !== "" || named.artist === "" ? named.album : ((await albumOf?.(named.title, named.artist, signal)) ?? "");
    return {
      kind: own ?? "m4a",
      body,
      hash,
      durationMs: analysis.durationMs,
      title: fit(named.title || "Untitled"),
      artist: fit(named.artist),
      album: fit(album),
      cover,
      bpm: analysis.bpm,
      energy: analysis.energy,
      camelotKey: analysis.camelotKey,
      beatOffsetMs: analysis.beatOffsetMs,
      integratedLufs: analysis.integratedLufs,
      cues: analysis.cues,
    };
  };
}
