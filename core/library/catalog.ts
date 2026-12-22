/**
 * Picks an album out of a MusicBrainz recording search answer (`recordings[]` with `score`, `title`, `artist-credit`,
 * `releases`). Only a recording with the same title and artist and a high enough score counts, and only an official album
 * that is not a compilation or live record; a wrong album is worse than none. Pure.
 */
const fold = (text: string): string => text.normalize("NFC").toLowerCase().replace(/[’']/g, "'").trim();

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const get = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined);
const string = (value: unknown): string => (typeof value === "string" ? value : "");

function isAlbum(release: unknown): boolean {
  const group = get(release, "release-group");
  return get(release, "status") === "Official" && get(group, "primary-type") === "Album" && list(get(group, "secondary-types")).length === 0;
}

function matches(recording: unknown, want: { title: string; artist: string; minScore: number }): boolean {
  const score = get(recording, "score");
  const credited = list(get(recording, "artist-credit")).map((credit) => fold(string(get(credit, "name"))));
  return typeof score === "number" && score >= want.minScore && fold(string(get(recording, "title"))) === fold(want.title) && credited.includes(fold(want.artist));
}

export function pickAlbum(answer: unknown, want: { title: string; artist: string; minScore: number }): string | null {
  for (const recording of list(get(answer, "recordings"))) {
    if (!matches(recording, want)) continue;
    const albums = list(get(recording, "releases")).filter(isAlbum);
    // The earliest is the original rather than a reissue.
    albums.sort((a, b) => (string(get(a, "date")) || "9999").localeCompare(string(get(b, "date")) || "9999"));
    const title = string(get(albums[0], "title"));
    if (title !== "") return title;
  }
  return null;
}
