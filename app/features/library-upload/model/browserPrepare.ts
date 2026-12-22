import { audioKindOf, AUDIO_HEAD_BYTES, isConvertibleAudio, type AudioKind } from "../../../../core";
import { readId3, readMp4, titleFromName } from "./tags";
import { coverFromId3, coverFromMp4 } from "./cover";
import { PrepareError, type PreparePool } from "./prepare";
import type { Convert } from "./convert";
import type { PrepareFile } from "./types";

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** "mp3" or "m4a" for a file that goes up as it is, null for one to convert; anything else is refused. */
function acceptedKind(bytes: ArrayBuffer): AudioKind | null {
  const head = new Uint8Array(bytes, 0, Math.min(AUDIO_HEAD_BYTES, bytes.byteLength));
  const own = audioKindOf(head);
  if (own === null && !isConvertibleAudio(head)) throw new PrepareError("unsupported");
  return own;
}

const fitter = (limit: number) => (text: string): string => text.slice(0, limit);

/** The tags and cover picture of a file that is uploaded as it is. */
function ownMetadata(kind: AudioKind | null, bytes: Uint8Array) {
  return kind === "mp3" ? { tags: readId3(bytes), cover: coverFromId3(bytes) } : { tags: readMp4(bytes), cover: coverFromMp4(bytes) };
}

/**
 * Turns one chosen file into what the queue uploads. mp3 and m4a go as they are (never re-encoded); WAV, FLAC, Ogg and
 * WebM are converted to m4a here in the browser (ADR 0002). The type is judged from the first bytes; anything else is
 * refused. The tags come from the file, the title from the file name when the file has none. Energy and key are not
 * measured (null).
 */
export function makePrepare(pool: PreparePool, maxTagLength: () => number, convert: Convert): PrepareFile {
  return async (file, signal) => {
    const bytes = await file.arrayBuffer();
    if (signal.aborted) throw new PrepareError("cancelled");
    const own = acceptedKind(bytes);
    // Analysed first: it refuses a track that is too long before any time goes into converting it.
    const analysis = await pool.analyze(file, signal);
    const converted = own === null ? await convert(file) : null;
    if (signal.aborted) throw new PrepareError("cancelled");
    const body = converted?.body ?? file;
    const hash = hex(await crypto.subtle.digest("SHA-256", converted === null ? bytes : await body.arrayBuffer()));
    const { tags, cover } = converted ?? ownMetadata(own, new Uint8Array(bytes));
    const fit = fitter(maxTagLength());
    return {
      kind: own ?? "m4a",
      body,
      hash,
      durationMs: analysis.durationMs,
      title: fit(tags.title || titleFromName(file.name) || "Untitled"),
      artist: fit(tags.artist),
      album: fit(tags.album),
      cover,
      bpm: analysis.bpm,
      energy: null,
      camelotKey: null,
      integratedLufs: analysis.integratedLufs,
      cues: analysis.cues,
    };
  };
}
