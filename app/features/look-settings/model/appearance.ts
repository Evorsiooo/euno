import { MAX_ACCENT_CHROMA, MIN_ACCENT_LABEL_CONTRAST, THEME_CHOICES, TYPE_CHOICES, accentLabelContrast, type ThemeChoice, type TypeChoice } from "../../../../core";
import { field } from "../../../entities/session/json";

export type Appearance = { readonly accentHue: number; readonly accentChroma: number; readonly themeDefault: ThemeChoice; readonly typePreset: TypeChoice };

export const THEME_LABELS: Readonly<Record<ThemeChoice, string>> = { system: "Follow the device", light: "Light", dark: "Dark" };
export const TYPE_LABELS: Readonly<Record<TypeChoice, string>> = { standard: "Standard", plain: "Plain headings", device: "Device fonts" };
export const MAX_CHROMA = MAX_ACCENT_CHROMA;

/** Reads the admin read of the `appearance` group. Null when it does not have the expected shape. Exported for tests. */
export function appearanceFromSettings(settings: unknown): Appearance | null {
  const hue = field(settings, "accentHue");
  const chroma = field(settings, "accentChroma");
  const theme = THEME_CHOICES.find((choice) => choice === field(settings, "themeDefault"));
  const typePreset = TYPE_CHOICES.find((choice) => choice === field(settings, "typePreset"));
  if (typeof hue !== "number" || typeof chroma !== "number" || theme === undefined || typePreset === undefined) return null;
  return { accentHue: hue, accentChroma: chroma, themeDefault: theme, typePreset };
}

/** The weakest contrast of the button label on the accent for these values, and whether the server will accept it. */
export function labelContrast(appearance: Pick<Appearance, "accentHue" | "accentChroma">): { readonly ratio: number; readonly readable: boolean } {
  const ratio = accentLabelContrast(appearance.accentHue, appearance.accentChroma);
  return { ratio, readable: ratio >= MIN_ACCENT_LABEL_CONTRAST };
}

/** Rounds a slider value to the step the screen uses, so floating point noise never reaches the form. */
export function roundTo(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toFixed(6));
}
