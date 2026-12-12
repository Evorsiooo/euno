/** Joins class names, skipping empty values. Only ever called with full literal class strings, so Tailwind can read them. */
export function cx(...parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === "string" && part !== "").join(" ");
}
