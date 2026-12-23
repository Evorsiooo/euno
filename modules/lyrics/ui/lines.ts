import { field } from "../../../app/entities/session/json";
import type { LyricLine } from "../parse";

const isLine = (value: unknown): value is LyricLine => {
  const atMs = field(value, "atMs");
  return (atMs === null || typeof atMs === "number") && typeof field(value, "text") === "string";
};

/** The lines of an answer, or null when it is not one. */
export function linesOf(body: unknown): readonly LyricLine[] | null {
  const lines = field(body, "lines");
  return Array.isArray(lines) ? lines.filter(isLine) : null;
}
