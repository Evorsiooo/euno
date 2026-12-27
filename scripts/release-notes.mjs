/**
 * Reads RELEASE_NOTES.md: a first line `# Euno <version>`, optionally followed by ": words" for the title, then the
 * notes. `null` when the first line is not that.
 */
export function releaseFrom(text) {
  const [first = "", ...rest] = text.replace(/\r\n/g, "\n").split("\n");
  const match = /^# (Euno (\d+\.\d+\.\d+)(?::\s.+)?)\s*$/.exec(first);
  return match === null ? null : { title: match[1].trim(), version: match[2], notes: rest.join("\n").trim() };
}
