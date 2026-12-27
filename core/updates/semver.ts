/** A version such as "1.4.0" or "v1.4.0-beta.1". Build metadata after "+" is ignored. */
export interface Semver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** Dot-separated pieces after "-". Empty for a normal release. */
  readonly pre: readonly string[];
}

const PATTERN = /^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Reads a version, or `null` when the text is not one. */
export function parseSemver(text: string): Semver | null {
  const match = PATTERN.exec(text.trim());
  if (match === null) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4] === undefined ? [] : match[4].split(".") };
}

/** One dot-separated piece of a pre-release: numbers compare as numbers and come before words. */
function compareIdentifier(x: string, y: string): number {
  const xNumber = /^\d+$/.test(x);
  const yNumber = /^\d+$/.test(y);
  if (xNumber !== yNumber) return xNumber ? -1 : 1;
  if (xNumber) return Math.sign(Number(x) - Number(y));
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

function comparePre(a: readonly string[], b: readonly string[]): number {
  // A release (no pieces) is newer than any pre-release of the same numbers.
  if (a.length === 0 || b.length === 0) return Math.sign(b.length - a.length);
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const difference = compareIdentifier(a[i] as string, b[i] as string);
    if (difference !== 0) return difference;
  }
  // All shared pieces are equal: the longer list is newer.
  return Math.sign(a.length - b.length);
}

/** True when `version` is a newer release than `current`. Text that is not a version is never newer. */
export function isNewer(version: string, current: string): boolean {
  const latest = parseSemver(version);
  const here = parseSemver(current);
  return latest !== null && here !== null && compareSemver(latest, here) > 0;
}

/** Negative when `a` is older than `b`, zero when equal, positive when newer. Follows semver.org precedence. */
export function compareSemver(a: Semver, b: Semver): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch || comparePre(a.pre, b.pre);
}
