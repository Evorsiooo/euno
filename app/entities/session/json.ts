/** Reads `value.a.b` from an answer of unknown shape. Gives `undefined` when any step is missing, so callers check the type of what they get. */
export function field(value: unknown, ...path: readonly string[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null || !(key in current)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}
