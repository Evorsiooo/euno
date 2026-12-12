import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Computes the contrast of the colour tokens in app/styles/tokens.css (WCAG 2.2 formula,
 * design guide section 5) for the light and the dark theme, with the station accent from
 * app/styles/station.tokens.css. Run again after editing a colour or the station hue.
 */

const TOKENS = readFileSync("app/styles/tokens.css", "utf8");
const STATION = readFileSync("app/styles/station.tokens.css", "utf8");

type Theme = "light" | "dark";
type Rgb = readonly [number, number, number];

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current.trim());
  return parts;
}

function readStation(name: string): number {
  const match = new RegExp(`--${name}:\\s*([0-9.]+)\\s*;`).exec(STATION);
  if (match?.[1] === undefined) throw new Error(`Missing station value ${name}`);
  return Number(match[1]);
}

/** Reads every `--color-x: light-dark(a, b);` pair. */
function readColors(): Map<string, readonly [string, string]> {
  const colors = new Map<string, readonly [string, string]>();
  for (const match of TOKENS.matchAll(/--color-([a-z-]+):\s*light-dark\((.+)\);/g)) {
    const name = match[1];
    const body = match[2];
    if (name === undefined || body === undefined) continue;
    const [light, dark] = splitTopLevel(body);
    if (light === undefined || dark === undefined) throw new Error(`Bad colour ${name}`);
    colors.set(name, [light, dark]);
  }
  return colors;
}

function oklchToRgb(source: string, hue: number, chroma: number): Rgb {
  const resolved = source
    .replace(/var\(--station-accent-hue\)/g, String(hue))
    .replace(/var\(--station-accent-chroma\)/g, String(chroma));
  const match = /^oklch\(([0-9.]+)%\s+([0-9.]+)\s+([0-9.]+)(?:deg)?\)$/.exec(resolved);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined) {
    throw new Error(`Cannot read colour: ${source}`);
  }
  const l = Number(match[1]) / 100;
  const c = Number(match[2]);
  const h = (Number(match[3]) * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin: Rgb = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return [lin[0], lin[1], lin[2]].map((v) => Math.min(1, Math.max(0, v))) as unknown as Rgb;
}

function luminance(rgb: Rgb): number {
  // oklchToRgb already returns linear-light values, which is what the WCAG formula needs.
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

function palette(theme: Theme, hue: number, chroma: number): (name: string) => Rgb {
  const colors = readColors();
  return (name) => {
    const pair = colors.get(name);
    if (pair === undefined) throw new Error(`Unknown colour token ${name}`);
    return oklchToRgb(theme === "light" ? pair[0] : pair[1], hue, chroma);
  };
}

const SIGNALS = ["on-air", "synced", "warn", "error"] as const;
const SURFACES = ["canvas", "surface", "surface-muted"] as const;

/** [foreground, background, minimum ratio, why] */
function requiredPairs(): readonly (readonly [string, string, number])[] {
  const pairs: [string, string, number][] = [];
  for (const surface of SURFACES) {
    pairs.push(["fg", surface, 4.5], ["fg-muted", surface, 4.5]);
    pairs.push(["line-strong", surface, 3], ["focus", surface, 3]);
    for (const signal of SIGNALS) pairs.push([signal, surface, 4.5]);
  }
  pairs.push(["accent-fg", "accent", 4.5], ["accent-fg", "accent-hover", 4.5], ["fg", "accent-soft", 4.5]);
  pairs.push(["ink-fg", "ink", 4.5], ["ink", "canvas", 4.5]); // ink button and ink fills (checked controls, progress)
  pairs.push(["ink", "surface", 3], ["accent", "accent-fg", 4.5]);
  for (const signal of SIGNALS) {
    pairs.push([`${signal}-fg`, signal, 4.5], ["fg", `${signal}-soft`, 4.5], [signal, `${signal}-soft`, 4.5]);
  }
  pairs.push(["canvas", "fg", 4.5]); // tooltip text on its fill
  pairs.push(["fg", "control", 4.5], ["fg", "control-hover", 4.5]); // secondary and quiet buttons
  pairs.push(["edge", "surface", 1.2]); // button outline: decoration, the label names the button
  return pairs;
}

const HUE = readStation("station-accent-hue");
const CHROMA = readStation("station-accent-chroma");

describe.each<Theme>(["light", "dark"])("colour tokens, %s theme", (theme) => {
  it("meets the contrast numbers of the design guide for every used pair", () => {
    const colour = palette(theme, HUE, CHROMA);
    const failures = requiredPairs()
      .map(([fg, bg, min]) => ({ fg, bg, min, got: ratio(colour(fg), colour(bg)) }))
      .filter((pair) => pair.got < pair.min)
      .map((pair) => `${pair.fg} on ${pair.bg}: ${pair.got.toFixed(2)} (needs ${pair.min})`);
    expect(failures).toEqual([]);
  });

  it("keeps the accent readable for any station hue at the allowed chroma", () => {
    const failures: string[] = [];
    for (let hue = 0; hue < 360; hue += 10) {
      const colour = palette(theme, hue, 0.17);
      for (const [fg, bg, min] of requiredPairs()) {
        if (!fg.startsWith("accent") && !bg.startsWith("accent") && fg !== "focus") continue;
        const got = ratio(colour(fg), colour(bg));
        if (got < min) failures.push(`hue ${hue}: ${fg} on ${bg} ${got.toFixed(2)} < ${min}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("station token file", () => {
  it("keeps the default chroma within the documented limit", () => {
    expect(CHROMA).toBeLessThanOrEqual(0.17);
    expect(HUE).toBeGreaterThanOrEqual(0);
    expect(HUE).toBeLessThan(360);
  });
});
