/**
 * LRCLIB (https://lrclib.net/docs, read 2026-12-23): a free lyrics database. No key is needed. It asks every
 * program to name itself with a link, matches a length within 2 seconds, and answers 404 when it has no match.
 */
import { APP_VERSION } from "../../../core/updates/version";
import { parseLrc, plainLines } from "../parse";
import type { LyricsProvider } from "../provider";

const ADDRESS = "https://lrclib.net/api/get";
/** The longest track LRCLIB accepts. */
const MAX_SECONDS = 3_600;

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const textOf = (body: unknown, key: string): string => {
  const value = (body as Record<string, unknown> | null)?.[key];
  return typeof value === "string" ? value : "";
};

export function lrclibProvider(fetcher: Fetcher): LyricsProvider {
  return {
    async find(song, timeoutMs) {
      if (song.title === "" || song.artist === "" || song.durationSeconds < 1 || song.durationSeconds > MAX_SECONDS) return [];
      const query = new URLSearchParams({ track_name: song.title, artist_name: song.artist, duration: String(song.durationSeconds) });
      if (song.album !== "") query.set("album_name", song.album);
      const response = await fetcher(`${ADDRESS}?${query.toString()}`, {
        headers: { accept: "application/json", "user-agent": `Euno/${APP_VERSION} (https://github.com/Evorsiooo/euno)` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 404) return [];
      if (!response.ok) throw new Error(`lyrics source answered ${response.status}`);
      const body: unknown = await response.json();
      const synced = parseLrc(textOf(body, "syncedLyrics"));
      return synced.length > 0 ? synced : plainLines(textOf(body, "plainLyrics"));
    },
  };
}
