import { z } from "zod";
import { HOME_BLOCK_IDS, MAX_LINK_LABEL, MAX_LINK_URL, NO_THEME, THEME_HEX, THEME_KEYS, type ThemeColors, type HomeBlockSetting, type HomeLink } from "../../core";
import type { FieldSpec } from "./fields";

/** One of a fixed list of words (a theme choice, for example). */
export function choice<T extends string>(def: T, options: readonly [T, ...T[]]): FieldSpec<T> {
  return { default: def, schema: z.enum(options) };
}

/** The Home's blocks: every known block exactly once, each switched on or off, in the order shown. */
export function homeBlocks(def: readonly HomeBlockSetting[]): FieldSpec<readonly HomeBlockSetting[]> {
  return {
    default: def,
    schema: z
      .array(z.object({ id: z.enum(HOME_BLOCK_IDS), enabled: z.boolean() }).strict())
      .length(HOME_BLOCK_IDS.length)
      .refine((list) => new Set(list.map((b) => b.id)).size === HOME_BLOCK_IDS.length)
      .readonly(),
  };
}

function isWebAddress(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** A short list of links: a label of 1 to `MAX_LINK_LABEL` characters and a web address (http or https) of at most `MAX_LINK_URL`. */
export function linkList(def: readonly HomeLink[], maxItems: number): FieldSpec<readonly HomeLink[]> {
  return {
    default: def,
    schema: z
      .array(z.object({ label: z.string().trim().min(1).max(MAX_LINK_LABEL), url: z.string().trim().max(MAX_LINK_URL).refine(isWebAddress) }).strict())
      .max(maxItems)
      .readonly(),
  };
}

/** A theme's changed colours, for light and dark: known names only, each `#rrggbb`. */
export function themeColors(): FieldSpec<ThemeColors> {
  const mode = z.partialRecord(z.enum(THEME_KEYS), z.string().regex(THEME_HEX));
  return { default: NO_THEME, schema: z.object({ light: mode, dark: mode }).strict() };
}
