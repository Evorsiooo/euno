/**
 * Reading playlist files (ux-spec 5.2, "Add tracks"): `.m3u`, `.m3u8` and `.pls` text, so a station that moves in keeps its
 * playlists. Pure text in, plain entries out: no network, no files. The formats are de facto conventions without one
 * official spec, so the reader is tolerant: it keeps what it understands and counts the rest as skipped.
 *
 * - M3U: one location per line; `#` lines are comments, except `#EXTINF:<seconds>,<title>` which describes the next location.
 * - PLS: an INI-style `[playlist]` with numbered keys `File1=`, `Title1=`, `Length1=`.
 *
 * Web addresses are never followed: an entry that is a web address (anything with `://` except `file://`) is skipped, so a playlist file cannot make the page fetch
 * anything. Only the file name at the end of a location is used, to match files the person added at the same time.
 */

export interface PlaylistEntry {
  /** The location as written in the file. */
  readonly location: string;
  /** The last part of the location (after the last `/` or `\`), the name to match a file by. */
  readonly fileName: string;
  readonly title: string | null;
  readonly seconds: number | null;
}

export interface ParsedPlaylist {
  readonly entries: readonly PlaylistEntry[];
  /** Lines that held a location but could not be used (a web address, an empty name). */
  readonly skipped: number;
  /** True when the file had more usable entries than `maxEntries`; the extra ones are not in `entries`. */
  readonly truncated: boolean;
}

const WEB = /^(?!file:)[a-z][a-z0-9+.-]{1,15}:\/\//i;

/** The name at the end of a location, or "" when there is none. A `file://` prefix and a drive letter are tolerated. */
export function baseName(location: string): string {
  const isFile = /^file:\/\//i.test(location.trim());
  const trimmed = location.trim().replace(/^file:\/\/\/?/i, "");
  const parts = trimmed.split(/[\\/]/);
  const last = (parts[parts.length - 1] ?? "").trim();
  // One form for accented letters: some systems write "é" as two characters, others as one.
  if (!isFile) return last.normalize("NFC");
  // A `file://` address writes spaces and other characters as %20 and the like; a bad escape leaves the text as it is.
  try {
    return decodeURIComponent(last).normalize("NFC");
  } catch {
    return last.normalize("NFC");
  }
}

/** A playlist's name from its file name: no folder, no `.m3u`/`.m3u8`/`.pls` ending. */
export function playlistNameOf(fileName: string): string {
  return baseName(fileName).replace(/\.(m3u8?|pls)$/i, "").trim();
}

export function isPlaylistFileName(fileName: string): boolean {
  return /\.(m3u8?|pls)$/i.test(fileName.trim());
}

type Raw = { location: string; title: string | null; seconds: number | null };

function secondsOf(text: string | undefined): number | null {
  if (text === undefined || !/^\d{1,9}$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return value > 0 ? value : null;
}

/** Reads `#EXTINF:<seconds>,<title>` by hand (a pattern with two optional parts around spaces can take quadratic time on a long line). Null for any other `#` line. */
function extinf(line: string): { title: string | null; seconds: number | null } | null {
  const tag = "#EXTINF:";
  if (!line.toUpperCase().startsWith(tag)) return null;
  const rest = line.slice(tag.length);
  const comma = rest.indexOf(",");
  const length = (comma === -1 ? rest : rest.slice(0, comma)).trim().split(".")[0];
  const title = comma === -1 ? "" : rest.slice(comma + 1).trim();
  return { title: title === "" ? null : title, seconds: secondsOf(length) };
}

function readM3u(lines: readonly string[]): Raw[] {
  const out: Raw[] = [];
  let pending: { title: string | null; seconds: number | null } | null = null;
  for (const line of lines) {
    const text = line.trim();
    if (text === "") continue;
    if (text.startsWith("#")) {
      const info = extinf(text);
      if (info !== null) pending = info;
      continue;
    }
    // Some exports put quotes around each location.
    out.push({ location: text.replace(/^"(.*)"$/, "$1"), title: pending?.title ?? null, seconds: pending?.seconds ?? null });
    pending = null;
  }
  return out;
}

function readPls(lines: readonly string[]): Raw[] {
  const files = new Map<number, Raw>();
  const at = (n: number): Raw => {
    const found = files.get(n) ?? { location: "", title: null, seconds: null };
    files.set(n, found);
    return found;
  };
  for (const line of lines) {
    const match = /^\s*(file|title|length)(\d{1,6})\s*=(.*)$/i.exec(line);
    if (match === null) continue;
    const [, key, number, value] = match;
    const entry = at(Number(number));
    const text = (value ?? "").trim();
    if (key?.toLowerCase() === "file") entry.location = text;
    else if (key?.toLowerCase() === "title") entry.title = text === "" ? null : text;
    else entry.seconds = secondsOf(text);
  }
  return [...files.entries()].sort((a, b) => a[0] - b[0]).map(([, raw]) => raw).filter((raw) => raw.location !== "");
}

/**
 * Reads a playlist file. The kind is judged from the text (a `[playlist]` line means PLS), not from the file name, so a
 * wrong ending does not matter. Never throws. At most `maxEntries` entries are kept; the rest only set `truncated`.
 */
export function parsePlaylistFile(text: string, maxEntries: number): ParsedPlaylist {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  const isPls = lines.some((line) => /^\s*\[playlist\]\s*$/i.test(line));
  const raws = isPls ? readPls(lines) : readM3u(lines);
  const entries: PlaylistEntry[] = [];
  let skipped = 0;
  let truncated = false;
  for (const raw of raws) {
    const fileName = baseName(raw.location);
    if (WEB.test(raw.location) || fileName === "") {
      skipped += 1;
    } else if (entries.length >= maxEntries) {
      truncated = true;
    } else {
      entries.push({ location: raw.location, fileName, title: raw.title, seconds: raw.seconds });
    }
  }
  return { entries, skipped, truncated };
}

/** A file the person added together with the playlist file, once it is a Library track. */
export interface AddedFile {
  readonly fileName: string;
  readonly trackId: string;
}

export interface ImportMatch {
  /** Track ids in playlist order, each once. */
  readonly trackIds: readonly string[];
  /** File names of entries that match no added file. */
  readonly missing: readonly string[];
  /** Entries that repeated a track already in the list. */
  readonly repeats: number;
}

/**
 * Matches entries to the added files by file name, ignoring case. A name that two added files share goes to the first one.
 * Entries that match nothing are reported by name, so the person sees what was left out.
 */
export function matchEntries(entries: readonly PlaylistEntry[], added: readonly AddedFile[]): ImportMatch {
  const byName = new Map<string, string>();
  for (const file of added) {
    const key = baseName(file.fileName).toLowerCase();
    if (key !== "" && !byName.has(key)) byName.set(key, file.trackId);
  }
  const trackIds: string[] = [];
  const seen = new Set<string>();
  const missing: string[] = [];
  let repeats = 0;
  for (const entry of entries) {
    const id = byName.get(entry.fileName.toLowerCase());
    if (id === undefined) missing.push(entry.fileName);
    else if (seen.has(id)) repeats += 1;
    else {
      seen.add(id);
      trackIds.push(id);
    }
  }
  return { trackIds, missing, repeats };
}
