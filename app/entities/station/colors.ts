import { NO_THEME, THEME_HEX, THEME_KEYS, THEME_MODES, themeProblems, themeTokens, type Palette, type ThemeColors } from "../../../core";
import { field } from "../session/json";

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

const STYLE_ID = "station-theme";

/**
 * The style that sets these tokens: the light ones, then the dark ones where the device or the person asks for dark.
 * The DJ desk is dark in both, so it always takes the dark ones.
 */
export function themeCss(colors: ThemeColors): string {
  const tokens = [...themeTokens(colors)];
  if (tokens.length === 0) return "";
  const [light, dark] = [0, 1].map((at) => tokens.map(([name, pair]) => `--color-${name}: ${pair[at] ?? ""};`).join(" "));
  // Plain values, not `light-dark()`: the build rewrites that only in style sheets, and older browsers do not know it.
  return `:root { ${light} } @media (prefers-color-scheme: dark) { :root { ${dark} } } :root[data-theme="light"] { ${light} } :root[data-theme="dark"] { ${dark} } [data-desk] { ${dark} }`;
}

/**
 * Puts a theme's colours over the built-in tokens of a page, or takes them away. It only writes what differs, so it may
 * be called again from a watcher of the same page.
 */
export function applyColors(page: Document, colors: ThemeColors): void {
  const css = themeCss(colors);
  const existing = page.getElementById(STYLE_ID);
  if ((existing?.textContent ?? "") === css) return;
  if (css === "") existing?.remove();
  else if (existing === null) page.head.appendChild(Object.assign(page.createElement("style"), { id: STYLE_ID, textContent: css }));
  else existing.textContent = css;
}
