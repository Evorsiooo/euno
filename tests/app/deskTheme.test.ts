import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { themeCss } from "../../app/entities/station/colors";

const DESK = readFileSync("app/styles/desk.tokens.css", "utf8");

/** WCAG 2.2 luminance of a grey or colour written as `oklch(L% C h)`. */
function luminance(name: string): number {
  const found = new RegExp(`--color-${name}: oklch\\(([0-9.]+)% ([0-9.]+) ([0-9.]+)deg\\)`).exec(DESK);
  if (found === null) throw new Error(`Missing ${name}`);
  const [lightness, chroma, hue] = [Number(found[1]) / 100, Number(found[2]), (Number(found[3]) * Math.PI) / 180];
  const [a, b] = [chroma * Math.cos(hue), chroma * Math.sin(hue)];
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return (
    0.2126 * clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) +
    0.7152 * clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) +
    0.0722 * clamp(-0.0041960863 * l - 0.7034186147 * m + 1.7076147 * s)
  );
}

const contrast = (one: string, two: string): number => {
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

describe("the DJ desk's own look", () => {
  it("is not recoloured by a station's theme", () => {
    expect(themeCss({ light: { canvas: "#f6f5f1" }, dark: { canvas: "#101010" } })).not.toContain("data-desk");
  });

  it("can be read: words on every panel, and on what is filled", () => {
    for (const on of ["canvas", "surface", "surface-muted", "control", "control-hover"]) {
      for (const text of ["fg", "fg-muted"]) expect(contrast(text, on), `${text} on ${on}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const text of ["on-air", "synced", "warn", "error"]) {
      expect(contrast(text, "surface"), text).toBeGreaterThanOrEqual(4.5);
      expect(contrast(`${text}-fg`, text), `${text}-fg`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, `${text}-soft`), `${text}-soft`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast("accent-fg", "accent")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("ink-fg", "ink")).toBeGreaterThanOrEqual(4.5);
  });
});
