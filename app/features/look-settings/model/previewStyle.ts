import { DEFAULT_TYPE_CHOICE, type ThemeMode } from "../../../../core";
import type { Appearance } from "./appearance";

const DEVICE_FONTS = 'system-ui, -apple-system, "Segoe UI", "Roboto", "Helvetica Neue", sans-serif';

const FONTS: Readonly<Record<Appearance["typePreset"], string>> = {
  standard: "",
  plain: "--font-display: var(--font-sans) !important;",
  device: `--font-sans: ${DEVICE_FONTS} !important; --font-display: ${DEVICE_FONTS} !important;`,
};

/** The style that shows a draft's lettering and the mode being edited on a page that is showing the saved look. */
export function previewStyle(look: Appearance, mode: ThemeMode): string {
  const fonts = look.typePreset === DEFAULT_TYPE_CHOICE ? "" : FONTS[look.typePreset];
  return `:root { color-scheme: ${mode} !important; ${fonts} }`;
}
