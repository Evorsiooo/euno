/**
 * Reads lyrics files: LRC (https://en.wikipedia.org/wiki/LRC_(file_format), read 2026-12-23), TTML
 * (https://www.w3.org/TR/ttml2/) and plain text. A file is read once, when it arrives, so a listener's
 * request only hands back the lines.
 */

export interface LyricLine {
  /** When the line starts, from the start of the track. Null in words with no timing. */
  readonly atMs: number | null;
  readonly text: string;
}

const byTime = (a: LyricLine, b: LyricLine): number => (a.atMs ?? 0) - (b.atMs ?? 0);
const oneSpaced = (text: string): string => text.replace(/\s+/g, " ").trim();

const STAMP = /^\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/;
/** `[ar:...]` and the other header tags of an LRC file. */
const HEADER = /^\[[a-z#]{1,8}:[^\]]*\]$/i;

/** The timed lines of an LRC file. Empty when it has none. */
export function parseLrc(source: string): readonly LyricLine[] {
  const found: LyricLine[] = [];
  let offsetMs = 0;
  for (const raw of source.split(/\r?\n/)) {
    let rest = raw.trim();
    const offset = /^\[offset:\s*([+-]?\d{1,7})\s*\]$/i.exec(rest);
    if (offset !== null) offsetMs = Number(offset[1]);
    const stamps: number[] = [];
    for (let stamp = STAMP.exec(rest); stamp !== null; stamp = STAMP.exec(rest)) {
      stamps.push(Number(stamp[1]) * 60_000 + Number(stamp[2]) * 1_000 + Number((stamp[3] ?? "").padEnd(3, "0")));
      rest = rest.slice(stamp[0].length).trimStart();
    }
    // Word-by-word stamps (`<00:12.30>`) are dropped: lines are what is shown.
    const text = oneSpaced(rest.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, ""));
    for (const atMs of stamps) found.push({ atMs, text });
  }
  // A positive offset shows the words sooner.
  return found.map((line) => ({ atMs: Math.max(0, (line.atMs ?? 0) - offsetMs), text: line.text })).sort(byTime);
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,4});/gi, (whole, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** TTML time: a clock time (`1:02.5`, `00:01:02.500`) or an offset (`62.5s`, `500ms`). Frames and ticks are not read. */
function ttmlTime(value: string): number | null {
  const offset = /^(\d+(?:\.\d+)?)(h|m|s|ms)?$/.exec(value);
  if (offset !== null) {
    const unit = { h: 3_600_000, m: 60_000, s: 1_000, ms: 1 }[offset[2] ?? "s"] ?? 1_000;
    return Math.round(Number(offset[1]) * unit);
  }
  const clock = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(value);
  if (clock === null) return null;
  return Math.round(Number(clock[1] ?? 0) * 3_600_000 + Number(clock[2]) * 60_000 + Number(clock[3]) * 1_000);
}

const beginOf = (tag: string): number | null => {
  const found = /\sbegin\s*=\s*["']([^"']{1,32})["']/.exec(tag);
  return found === null ? null : ttmlTime(found[1]!.trim());
};

/** The text inside one paragraph: line breaks become spaces, other tags are removed. */
const paragraphText = (inner: string): string =>
  oneSpaced(decode(inner.replace(/<(?:[\w-]+:)?br\b[^<>]*>/g, " ").replace(/<[^<>]*>/g, "")));

/** The timed paragraphs of a TTML file. Each `begin` is read as a time from the start of the track. */
export function parseTtml(source: string): readonly LyricLine[] {
  const found: LyricLine[] = [];
  // Cut at each closing tag, so an unclosed paragraph costs nothing extra.
  for (const chunk of source.split(/<\/(?:[\w-]+:)?p\s*>/).slice(0, -1)) {
    const open = /<(?:[\w-]+:)?p(?=[\s>])[^<>]*>/.exec(chunk);
    if (open === null) continue;
    const inner = chunk.slice(open.index + open[0].length);
    const atMs = beginOf(open[0]) ?? beginOf(/<(?:[\w-]+:)?span\b[^<>]*>/.exec(inner)?.[0] ?? "");
    const text = paragraphText(inner);
    if (atMs !== null && text !== "") found.push({ atMs, text });
  }
  return found.sort(byTime);
}

/** Words with no timing, one line per line of text. */
export function plainLines(source: string): readonly LyricLine[] {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter((line) => !HEADER.test(line));
  while (lines[0] === "") lines.shift();
  while (lines[lines.length - 1] === "") lines.pop();
  return lines.map((text) => ({ atMs: null, text }));
}

/** Reads whichever kind of file this is. Empty when there are no words in it. */
export function readLyrics(source: string): readonly LyricLine[] {
  const clean = source.replace(/^\uFEFF/, "");
  if (/<(?:[\w-]+:)?tt[\s>]/.test(clean)) return parseTtml(clean);
  const timed = parseLrc(clean);
  return timed.some((line) => line.text !== "") ? timed : plainLines(clean);
}

/** The line being sung at this moment, or -1 before the first one. */
export function lineAt(lines: readonly LyricLine[], positionMs: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((lines[middle]!.atMs ?? Infinity) <= positionMs) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
