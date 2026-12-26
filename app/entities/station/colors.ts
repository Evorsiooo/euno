import { DEFAULT_PALETTES, NO_THEME, THEME_HEX, THEME_KEYS, THEME_MODES, paletteTokens, themeProblems, themeTokens, type Palette, type ThemeColors } from "../../../core";
import { field } from "../session/json";

/** Every colour token a theme may set. */
const TOKEN_NAMES = Object.keys(paletteTokens(DEFAULT_PALETTES.light));

/** The known, well-formed colours of an answer. A theme that could not be read is left out whole. */
export function colorsFromAnswer(value: unknown): ThemeColors {
  const [light, dark] = THEME_MODES.map((mode) => {
    const found: Partial<Record<keyof Palette, string>> = {};
    for (const key of THEME_KEYS) {
      const hex = field(value, mode, key);
      if (typeof hex === "string" && THEME_HEX.test(hex)) found[key] = hex;
    }
    return found;
  }) as [Partial<Palette>, Partial<Palette>];
  const colors = { light, dark };
  return themeProblems(colors).length === 0 ? colors : NO_THEME;
}

/**
 * Puts a theme's colours over the built-in tokens, and takes away the ones it no longer changes. It only writes what
 * differs, so it may be called again from a watcher of the same element.
 */
export function applyColors(root: HTMLElement, colors: ThemeColors): void {
  const tokens = themeTokens(colors);
  for (const name of TOKEN_NAMES) {
    const property = `--color-${name}`;
    const pair = tokens.get(name);
    const value = pair === undefined ? "" : `light-dark(${pair[0]}, ${pair[1]})`;
    if (root.style.getPropertyValue(property) === value) continue;
    if (value === "") root.style.removeProperty(property);
    else root.style.setProperty(property, value);
  }
}
