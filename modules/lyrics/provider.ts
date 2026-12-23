import type { LyricLine } from "./parse";

export interface LyricsQuery {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationSeconds: number;
}

/**
 * A place to ask for the words of a song. LRCLIB is the one Euno ships; an owner who wants another source
 * writes one of these and puts it in `createLyricsModule` (ADR 0001).
 */
export interface LyricsProvider {
  /** The lines, empty when it has none for this song. Throws when it could not be asked. */
  find(query: LyricsQuery, timeoutMs: number): Promise<readonly LyricLine[]>;
}
