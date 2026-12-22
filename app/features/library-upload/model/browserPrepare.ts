import { audioKindOf, AUDIO_HEAD_BYTES } from "../../../../core";
import { readId3, readMp4, titleFromName } from "./tags";
import { coverFromId3, coverFromMp4 } from "./cover";
import { PrepareError, type PreparePool } from "./prepare";
import type { PrepareFile } from "./types";

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * Turns one chosen file into what the queue uploads. Only mp3 and m4a are accepted, as they are (never re-encoded): the type is
 * judged from the first bytes. Other formats are refused here; converting them is not built (ADR 0002 leaves the backend open).
 * The tags come from the file, the title from the file name when the file has none. Energy and key are not measured (null).
 */
export function makePrepare(pool: PreparePool, maxTagLength: () => number): PrepareFile {
  return async (file, signal) => {
    const bytes = await file.arrayBuffer();
    if (signal.aborted) throw new PrepareError("cancelled");
    const kind = audioKindOf(new Uint8Array(bytes, 0, Math.min(AUDIO_HEAD_BYTES, bytes.byteLength)));
    if (kind === null) throw new PrepareError("unsupported");
    const [hash, analysis] = await Promise.all([crypto.subtle.digest("SHA-256", bytes).then(hex), pool.analyze(file, signal)]);
    const tags = kind === "mp3" ? readId3(new Uint8Array(bytes)) : readMp4(new Uint8Array(bytes));
    const limit = maxTagLength();
    const fit = (text: string): string => text.slice(0, limit);
    return {
      kind,
      body: file,
      hash,
      durationMs: analysis.durationMs,
      title: fit(tags.title !== "" ? tags.title : titleFromName(file.name) || "Untitled"),
      artist: fit(tags.artist),
      album: fit(tags.album),
      cover: kind === "mp3" ? coverFromId3(new Uint8Array(bytes)) : coverFromMp4(new Uint8Array(bytes)),
      bpm: analysis.bpm,
      energy: null,
      camelotKey: null,
      integratedLufs: analysis.integratedLufs,
      cues: analysis.cues,
    };
  };
}
