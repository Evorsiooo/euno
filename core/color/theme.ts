/**
 * Station themes: the colours an owner may change, for the light and the dark look, and how every other colour token
 * follows from them. Pure, so the server refuses a theme that cannot be read and the Appearance page says why, with the
 * same numbers. The defaults are the colours of `app/styles/tokens.css` (tests/core/theme.test.ts keeps them equal).
 */
export const THEME_MODES = ["light", "dark"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const THEME_KEYS = ["canvas", "panel", "side", "text", "muted", "line", "accent", "ink", "onAir", "synced", "warn", "error"] as const;
export type ThemeKey = (typeof THEME_KEYS)[number];

/** `#rrggbb` in lower case. */
export const THEME_HEX = /^#[0-9a-f]{6}$/;

export type Palette = Readonly<Record<ThemeKey, string>>;
/** What the owner changed; a colour not named keeps the built-in one. */
export type ThemeColors = Readonly<Record<ThemeMode, Partial<Palette>>>;

export const NO_THEME: ThemeColors = { light: {}, dark: {} };

export const DEFAULT_PALETTES: Readonly<Record<ThemeMode, Palette>> = {
  light: { canvas: "#f6f5f2", panel: "#ffffff", side: "#f0eeea", text: "#1c1a17", muted: "#66635a", line: "#e5e3dc", accent: "#7bc14e", ink: "#1c1a17", onAir: "#d4000b", synced: "#005fad", warn: "#8a5600", error: "#a50d1c" },
  dark: { canvas: "#11100f", panel: "#191816", side: "#0c0c0b", text: "#f0eeea", muted: "#a6a197", line: "#302f2c", accent: "#7bc14e", ink: "#f0eeea", onAir: "#ff766a", synced: "#6dbdff", warn: "#f3b94c", error: "#ff918e" },
};

type Rgb = readonly [number, number, number];

const channels = (hex: string): Rgb => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;
const toHex = (rgb: Rgb): string => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** `amount` of `over` laid on `base` (0 keeps the base, 1 gives `over`), mixed as screens do. */
export function mixHex(base: string, over: string, amount: number): string {
  const top = channels(over);
  return toHex(channels(base).map((v, i) => v + ((top[i] ?? 0) - v) * amount) as unknown as Rgb);
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two `#rrggbb` colours, 1 to 21. */
export function hexContrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** Black or white, whichever reads better on this fill. One of the two always reaches 4.5 to 1. */
export function readableOn(fill: string): string {
  return hexContrast(fill, "#000000") >= hexContrast(fill, "#ffffff") ? "#000000" : "#ffffff";
}

/** The strong outline, for what has no other sign of itself (an off switch): the secondary text colour faded towards the panel as far as it stays at 3 to 1. */
function strongLine(p: Palette): string {
  for (let amount = 0.4; amount > 0; amount -= 0.05) {
    const line = mixHex(p.muted, p.panel, amount);
    if ([p.panel, p.canvas].every((surface) => hexContrast(line, surface) >= 3.1)) return line;
  }
  return p.muted;
}

/** Hover goes away from the label on the fill, so the label only gets easier to read. */
const hovered = (fill: string): string => mixHex(fill, readableOn(fill) === "#000000" ? "#ffffff" : "#000000", 0.14);

/** `over` laid on the panel, as much of it (up to `amount`) as keeps each of these colours readable on the result. */
function shade(p: Palette, over: string, amount: number, readers: readonly string[]): string {
  for (let step = amount; step > 0.005; step -= 0.01) {
    const mixed = mixHex(p.panel, over, step);
    if (readers.every((colour) => hexContrast(colour, mixed) >= 4.5)) return mixed;
  }
  return p.panel;
}

function signal(name: string, p: Palette, colour: string): Readonly<Record<string, string>> {
  return { [name]: colour, [`${name}-fg`]: readableOn(colour), [`${name}-soft`]: shade(p, colour, 0.12, [colour, p.text, p.muted]) };
}

function accentTokens(p: Palette): Readonly<Record<string, string>> {
  return { accent: p.accent, "accent-hover": hovered(p.accent), "accent-fg": readableOn(p.accent), "accent-soft": shade(p, p.accent, 0.14, [p.text, p.muted]) };
}

/** Every colour token (the names in tokens.css without `--color-`) for one full palette. */
export function paletteTokens(p: Palette): Readonly<Record<string, string>> {
  return {
    canvas: p.canvas,
    surface: p.panel,
    side: p.side,
    "surface-muted": shade(p, p.text, 0.05, [p.text, p.muted]),
    control: p.panel,
    "control-hover": shade(p, p.text, 0.08, [p.text, p.muted]),
    fg: p.text,
    "fg-muted": p.muted,
    line: p.line,
    edge: mixHex(p.line, p.text, 0.1),
    "line-strong": strongLine(p),
    focus: p.text,
    ...accentTokens(p),
    ink: p.ink,
    "ink-fg": readableOn(p.ink),
    ...signal("on-air", p, p.onAir),
    ...signal("synced", p, p.synced),
    ...signal("warn", p, p.warn),
    ...signal("error", p, p.error),
  };
}

export const paletteOf = (colors: ThemeColors, mode: ThemeMode): Palette => ({ ...DEFAULT_PALETTES[mode], ...colors[mode] });

/**
 * The token values to set over the built-in ones, as `[light, dark]`. Nothing changed gives nothing; only the accent
 * changed gives only the accent family, so the rest stays exactly as built; anything else gives every token.
 */
export function themeTokens(colors: ThemeColors): ReadonlyMap<string, readonly [string, string]> {
  const changed = new Set(THEME_MODES.flatMap((mode) => Object.keys(colors[mode])));
  if (changed.size === 0) return new Map();
  const build = changed.size === 1 && changed.has("accent") ? accentTokens : paletteTokens;
  const light = build(paletteOf(colors, "light"));
  const dark = build(paletteOf(colors, "dark"));
  return new Map(Object.keys(light).map((name) => [name, [light[name] ?? "", dark[name] ?? ""] as const]));
}

/** `adminSide` is the Admin menu, a step from the side menu towards the text (tokens.css). */
export type ThemeProblem = { readonly mode: ThemeMode; readonly text: ThemeKey; readonly on: ThemeKey | "adminSide" };

/** Text colours and what they are written on. Each pair needs 4.5 to 1. */
const PAIRS: readonly (readonly [ThemeKey, ThemeProblem["on"]])[] = [
  ...(["text", "muted"] as const).flatMap((text) => (["canvas", "panel", "side", "adminSide"] as const).map((on) => [text, on] as const)),
  ...(["onAir", "synced", "warn", "error"] as const).flatMap((text) => (["canvas", "panel"] as const).map((on) => [text, on] as const)),
  // The strong button must stand out from the page, and doubles as the fill of checked boxes.
  ["ink", "canvas"],
  ["ink", "panel"],
];

/** The pairs that could not be read, among the modes the owner changed. */
export function themeProblems(colors: ThemeColors): readonly ThemeProblem[] {
  return THEME_MODES.flatMap((mode) => {
    if (Object.keys(colors[mode]).length === 0) return [];
    const p = paletteOf(colors, mode);
    const fills = { ...p, adminSide: mixHex(p.side, p.text, 0.05) };
    return PAIRS.filter(([text, on]) => hexContrast(p[text], fills[on]) < 4.5).map(([text, on]) => ({ mode, text, on }));
  });
}

export type ThemePreset = { readonly id: string; readonly name: string; readonly description: string; readonly colors: ThemeColors };

const preset = (id: string, name: string, description: string, light: Partial<Palette>, dark: Partial<Palette>): ThemePreset => ({ id, name, description, colors: { light, dark } });

/** Ready-made themes. Choosing one fills in the colours; every colour can then be changed. */
export const THEME_PRESETS: readonly ThemePreset[] = [
  { id: "default", name: "Paper", description: "Warm paper tones with a leaf green button.", colors: NO_THEME },
  preset(
    "slate",
    "Slate",
    "Cool greys with a blue button.",
    { canvas: "#f4f6f8", panel: "#ffffff", side: "#e9edf1", text: "#17202a", muted: "#55616e", line: "#dbe1e7", accent: "#5b9bf0", ink: "#1c2733" },
    { canvas: "#0f1318", panel: "#171d24", side: "#0a0d11", text: "#e8edf2", muted: "#9aa7b4", line: "#2a333d", accent: "#6aa8f7", ink: "#e8edf2" },
  ),
  preset(
    "midnight",
    "Midnight",
    "Deep navy with a violet button.",
    { canvas: "#f5f5fb", panel: "#ffffff", side: "#ebeaf6", text: "#1b1933", muted: "#5b5878", line: "#dedcee", accent: "#8b7cf6", ink: "#262252" },
    { canvas: "#0d0c1c", panel: "#15132b", side: "#090814", text: "#ecebfa", muted: "#a5a1c9", line: "#2b2850", accent: "#9d8ffa", ink: "#ecebfa" },
  ),
  preset(
    "sunset",
    "Sunset",
    "Sandy tones with an orange button.",
    { canvas: "#faf4ec", panel: "#fffdf9", side: "#f3eadd", text: "#2b1d12", muted: "#6f5c4c", line: "#e9ddcc", accent: "#f08a3c", ink: "#35251a" },
    { canvas: "#16100c", panel: "#201813", side: "#100b08", text: "#f5ebe0", muted: "#b7a494", line: "#3a2d23", accent: "#f59a52", ink: "#f5ebe0" },
  ),
  preset(
    "ocean",
    "Ocean",
    "Sea greens with a teal button.",
    { canvas: "#f1f7f6", panel: "#ffffff", side: "#e4efed", text: "#10231f", muted: "#4b635e", line: "#d5e4e1", accent: "#2fbfae", ink: "#143630" },
    { canvas: "#0b1413", panel: "#111d1b", side: "#070e0d", text: "#e4f2ef", muted: "#93aea9", line: "#22332f", accent: "#3fd0be", ink: "#e4f2ef" },
  ),
  preset(
    "contrast",
    "High contrast",
    "Black and white with a yellow button, for the strongest reading.",
    { canvas: "#ffffff", panel: "#ffffff", side: "#f2f2f2", text: "#000000", muted: "#333333", line: "#767676", accent: "#ffd400", ink: "#000000", onAir: "#b00000", synced: "#004a94", warn: "#6b4200", error: "#8f0010" },
    { canvas: "#000000", panel: "#0a0a0a", side: "#000000", text: "#ffffff", muted: "#d0d0d0", line: "#8a8a8a", accent: "#ffd400", ink: "#ffffff" },
  ),
];

/** Hue 0 to 360, strength and brightness 0 to 1: what the colour picker's square and strip move. */
export type Hsv = { readonly h: number; readonly s: number; readonly v: number };

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = channels(hex).map((value) => value / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const spread = max - Math.min(r, g, b);
  let sector = 0;
  if (spread !== 0) sector = max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return { h: sector * 60, s: max === 0 ? 0 : spread / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return toHex([channel(5), channel(3), channel(1)]);
}
