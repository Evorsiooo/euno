import { DEFAULT_TYPE_CHOICE } from "../../../../core";
import type { Appearance } from "./appearance";

const DEVICE_FONTS = 'system-ui, -apple-system, "Segoe UI", "Roboto", "Helvetica Neue", sans-serif';

const FONTS: Readonly<Record<Appearance["typePreset"], string>> = {
  standard: "",
  plain: "--font-display: var(--font-sans) !important;",
  device: `--font-sans: ${DEVICE_FONTS} !important; --font-display: ${DEVICE_FONTS} !important;`,
};

/** The style that shows a draft look on a page that is showing the saved one. It wins over what that page set itself. */
export function previewStyle(look: Appearance): string {
  const scheme = look.themeDefault === "system" ? "light dark" : look.themeDefault;
  const fonts = look.typePreset === DEFAULT_TYPE_CHOICE ? "" : FONTS[look.typePreset];
  return `:root { --station-accent-hue: ${look.accentHue} !important; --station-accent-chroma: ${look.accentChroma} !important; color-scheme: ${scheme} !important; ${fonts} }`;
}
