import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_PALETTES, NO_THEME, THEME_MODES, THEME_PRESETS, hexContrast, hexToHsv, hsvToHex, oklchToHex, paletteOf, paletteTokens, readableOn, themeProblems, themeTokens } from "../../core";

const TOKENS = readFileSync("app/styles/tokens.css", "utf8");
const NAMES = { canvas: "canvas", panel: "surface", side: "side", text: "fg", muted: "fg-muted", line: "line", accent: "accent", ink: "ink", onAir: "on-air", synced: "synced", warn: "warn", error: "error" } as const;

describe("the built-in palettes", () => {
  it("are the colours of tokens.css", () => {
    for (const [key, token] of Object.entries(NAMES)) {
      const found = [...new RegExp(`--color-${token}: light-dark\\((.*)\\);`).exec(TOKENS)![1]!.matchAll(/oklch\(([\d.]+)% (\S+) ([^)\s]+)/g)];
      for (const [at, mode] of THEME_MODES.entries()) {
        const [, lightness, chroma, hue] = found[at]!;
        const number = (text: string, station: number) => (text.startsWith("var(") ? station : Number.parseFloat(text));
        const hex = oklchToHex(Number(lightness) / 100, number(chroma!, 0.165), number(hue!, 135));
        expect([key, mode, DEFAULT_PALETTES[mode][key as keyof typeof NAMES]]).toEqual([key, mode, hex]);
      }
    }
  });
});

describe("a theme", () => {
  it("changes nothing when no colour is changed, and only the button family for a new accent", () => {
    expect(themeTokens(NO_THEME).size).toBe(0);
    expect([...themeTokens({ light: { accent: "#ff0000" }, dark: {} }).keys()]).toEqual(["accent", "accent-hover", "accent-fg", "accent-soft"]);
    expect([...themeTokens({ light: {}, dark: { side: "#000000" } }).keys()]).toEqual(Object.keys(paletteTokens(DEFAULT_PALETTES.light)));
  });

  it("keeps every ready-made theme readable, the derived colours too", () => {
    for (const preset of THEME_PRESETS) {
      expect([preset.id, themeProblems(preset.colors)]).toEqual([preset.id, []]);
      for (const mode of THEME_MODES) {
        const t = paletteTokens(paletteOf(preset.colors, mode)) as Record<string, string>;
        const pairs: [string, string, number][] = [["accent-fg", "accent", 4.5], ["accent-fg", "accent-hover", 4.5], ["ink-fg", "ink", 4.5], ["line-strong", "surface", 3], ["line-strong", "canvas", 3], ["fg", "accent-soft", 4.5], ["fg", "control-hover", 4.5], ["fg-muted", "surface-muted", 4.5], ["fg-muted", "control-hover", 4.5], ["fg-muted", "accent-soft", 4.5]];
        for (const signal of ["on-air", "synced", "warn", "error"]) pairs.push([`${signal}-fg`, signal, 4.5], [signal, `${signal}-soft`, 4.5], ["fg", `${signal}-soft`, 4.5]);
        const low = pairs.filter(([a, b, min]) => hexContrast(t[a]!, t[b]!) < min).map(([a, b]) => `${preset.id} ${mode} ${a}/${b} ${hexContrast(t[a]!, t[b]!).toFixed(2)}`);
        expect(low).toEqual([]);
      }
    }
  });

  it("names the pairs that cannot be read, only in a mode the owner changed", () => {
    expect(themeProblems({ light: { muted: "#eeeeee" }, dark: {} }).map((p) => `${p.mode} ${p.text} ${p.on}`)).toEqual(["light muted canvas", "light muted panel", "light muted side", "light muted adminSide"]);
  });

  it("keeps text readable on the shaded and tinted fills of any theme the server takes", () => {
    for (const light of [{ muted: "#767676", canvas: "#ffffff", side: "#ffffff", accent: "#000000" }, { accent: "#000000" }, { muted: "#6a6a6a", text: "#5a5a5a", onAir: "#900000" }]) {
      const t = paletteTokens(paletteOf({ light, dark: {} }, "light")) as Record<string, string>;
      const accepted = themeProblems({ light, dark: {} }).length === 0;
      for (const fill of ["surface-muted", "control-hover", "accent-soft", "on-air-soft", "synced-soft", "warn-soft", "error-soft"]) {
        for (const text of ["fg", "fg-muted"]) if (accepted) expect(hexContrast(t[text]!, t[fill]!), `${text} on ${fill}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("always has a readable label for a fill", () => {
    for (let h = 0; h < 360; h += 15) for (const v of [0.2, 0.5, 0.8, 1]) {
      const fill = hsvToHex({ h, s: 1, v });
      expect(hexContrast(fill, readableOn(fill))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("goes from hex to the picker's numbers and back", () => {
    for (const hex of ["#000000", "#ffffff", "#7bc14e", "#123456", "#ff00aa", "#808080"]) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });
});
