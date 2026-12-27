import {
  DEFAULT_PALETTES,
  THEME_CHOICES,
  THEME_KEYS,
  THEME_MODES,
  TYPE_CHOICES,
  paletteOf,
  themeProblems,
  type ThemeChoice,
  type ThemeColors,
  type ThemeKey,
  type ThemeMode,
  type ThemePreset,
  type ThemeProblem,
  type TypeChoice,
} from "../../../../core";
import { colorsFromAnswer } from "../../../entities/station/colors";
import { field } from "../../../entities/session/json";

export type Appearance = { readonly colors: ThemeColors; readonly themeDefault: ThemeChoice; readonly typePreset: TypeChoice; readonly design: string };

export const THEME_LABELS: Readonly<Record<ThemeChoice, string>> = { system: "Follow the device", light: "Light", dark: "Dark" };
export const TYPE_ABOUT: Readonly<Record<TypeChoice, string>> = {
  standard: "A display face for headings, a clean one for text.",
  plain: "One face for everything.",
  device: "The fonts of the visitor's own device.",
};

export const TYPE_LABELS: Readonly<Record<TypeChoice, string>> = { standard: "Standard", plain: "Plain headings", device: "Device fonts" };
export const MODE_LABELS: Readonly<Record<ThemeMode, string>> = { light: "Light", dark: "Dark" };
export const COLOR_LABELS: Readonly<Record<ThemeKey, string>> = {
  canvas: "Page",
  panel: "Panels",
  side: "Side menu",
  text: "Text",
  muted: "Secondary text",
  line: "Borders",
  accent: "Main button",
  ink: "Strong buttons",
  onAir: "On air",
  synced: "Information",
  warn: "Warnings",
  error: "Errors",
};

/** Reads the admin read of the `appearance` group. Null when it does not have the expected shape. Exported for tests. */
export function appearanceFromSettings(settings: unknown): Appearance | null {
  const colors = field(settings, "colors");
  const theme = THEME_CHOICES.find((choice) => choice === field(settings, "themeDefault"));
  const typePreset = TYPE_CHOICES.find((choice) => choice === field(settings, "typePreset"));
  const design = field(settings, "design");
  if (typeof design !== "string" || typeof colors !== "object" || colors === null || theme === undefined || typePreset === undefined) return null;
  return { colors: colorsFromAnswer(colors), themeDefault: theme, typePreset, design };
}

/** Changes one colour; `null` puts the built-in one back. A colour equal to the built-in one is not stored. */
export function withColor(colors: ThemeColors, mode: ThemeMode, key: ThemeKey, hex: string | null): ThemeColors {
  const rest: Partial<Record<ThemeKey, string>> = { ...colors[mode] };
  delete rest[key];
  return { ...colors, [mode]: hex === null || hex === DEFAULT_PALETTES[mode][key] ? rest : { ...rest, [key]: hex } };
}

/** The ready-made theme whose colours these are, or undefined for the owner's own. */
export function presetOf(colors: ThemeColors, presets: readonly ThemePreset[]): ThemePreset | undefined {
  return presets.find((preset) => THEME_MODES.every((mode) => THEME_KEYS.every((key) => paletteOf(preset.colors, mode)[key] === paletteOf(colors, mode)[key])));
}

/** Why a theme cannot be saved, one sentence for each pair that cannot be read. */
export function problemText({ mode, text, on }: ThemeProblem): string {
  return `${MODE_LABELS[mode]}: "${COLOR_LABELS[text]}" is hard to read on "${on === "adminSide" ? "Admin side menu" : COLOR_LABELS[on]}".`;
}

export const problemsOf = (colors: ThemeColors): readonly string[] => themeProblems(colors).map(problemText);
