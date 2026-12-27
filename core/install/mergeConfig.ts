/**
 * Merges a settings file such as `wrangler.jsonc` when both the owner and a new release changed it: what only the
 * owner changed stays, what only the release changed arrives. `null` when both changed the same value differently.
 */

/** JSON with comments and trailing commas, as `wrangler.jsonc` is written. Throws on anything else. */
export function parseJsonc(text: string): unknown {
  const token = /"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  const bare = text.replace(token, (match) => (match.startsWith('"') ? match : " "));
  const tidy = bare.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (match) => (match === "," ? "" : match));
  return JSON.parse(tidy) as unknown;
}

type Json = unknown;

const isObject = (value: Json): value is Readonly<Record<string, Json>> => typeof value === "object" && value !== null && !Array.isArray(value);

function same(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => same(a[key], b[key]));
}

const CLASH = Symbol("clash");

function mergeValue(base: Json, ours: Json, theirs: Json): Json {
  if (same(ours, base)) return theirs;
  if (same(theirs, base) || same(ours, theirs)) return ours;
  if (isObject(ours) && isObject(theirs)) return mergeObject(isObject(base) ? base : {}, ours, theirs);
  return mergeList(base, ours, theirs);
}

/** Lists are merged item by item only while all three are the same length. */
function mergeList(base: Json, ours: Json, theirs: Json): Json {
  if (!Array.isArray(base) || !Array.isArray(ours) || !Array.isArray(theirs)) return CLASH;
  if (base.length !== ours.length || base.length !== theirs.length) return CLASH;
  const items = base.map((item, i) => mergeValue(item, ours[i], theirs[i]));
  return items.includes(CLASH) ? CLASH : items;
}

function mergeObject(base: Readonly<Record<string, Json>>, ours: Readonly<Record<string, Json>>, theirs: Readonly<Record<string, Json>>): Json {
  const merged: Record<string, Json> = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
    const value = mergeValue(base[key], ours[key], theirs[key]);
    if (value === CLASH) return CLASH;
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

/** The merged file as text, or `null` when it cannot be merged. Comments are only lost when both sides changed it. */
export function mergeConfigFile(base: string, ours: string, theirs: string): string | null {
  try {
    const merged = mergeValue(parseJsonc(base), parseJsonc(ours), parseJsonc(theirs));
    return merged === CLASH ? null : `// Your values and the new release's, merged by an update.\n${JSON.stringify(merged, null, 2)}\n`;
  } catch {
    return null;
  }
}
