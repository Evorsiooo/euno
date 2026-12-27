import { DEFAULT_HOME_BLOCKS, DEFAULT_THEME_CHOICE, DEFAULT_TYPE_CHOICE, MAX_HOME_LINKS, THEME_CHOICES, TYPE_CHOICES, oklchToHex, themeProblems } from "../../core";
import { z } from "zod";
import { defineGroup, text, type SettingsGroup, type GroupValues } from "./fields";
import { choice, homeBlocks, linkList, themeColors } from "./fieldsMore";

const DEFAULT_DESIGN = "design-stage";

const APPEARANCE_FIELDS = {
  colors: themeColors(),
  themeDefault: choice(DEFAULT_THEME_CHOICE, THEME_CHOICES),
  typePreset: choice(DEFAULT_TYPE_CHOICE, TYPE_CHOICES),
  // The id of a design module. One that is not in this version shows the first design there is.
  design: text(DEFAULT_DESIGN, 1, 40),
};

const appearance = defineGroup("appearance", "public", APPEARANCE_FIELDS, (v) => themeProblems(v.colors).length === 0);

/**
 * A station saved before themes holds its accent as `accentHue` and `accentChroma` (fill lightness 74%, default hue 135,
 * strength 0.165). It reads as a theme with that accent; any other unknown field is still refused.
 */
function accentColours(hue: unknown, chroma: unknown): object | null {
  if (typeof hue !== "number" || typeof chroma !== "number" || (hue === 135 && chroma === 0.165)) return null;
  const accent = oklchToHex(0.74, Math.min(0.17, Math.max(0, chroma)), hue);
  return { light: { accent }, dark: { accent } };
}

function fromSavedAccent(input: unknown): unknown {
  if (typeof input !== "object" || input === null || !("accentHue" in input || "accentChroma" in input)) return input;
  const { accentHue: hue = 135, accentChroma: chroma = 0.165, ...rest } = input as Record<string, unknown>;
  const own = (rest as { colors?: unknown }).colors;
  const untouched = own === undefined || JSON.stringify(own) === JSON.stringify({ light: {}, dark: {} });
  const colors = untouched ? accentColours(hue, chroma) : null;
  return colors === null ? rest : { ...rest, colors };
}

/**
 * The station's look (ux-spec 6.2): its theme colours, the default light or dark, and the lettering. Public, because every
 * page applies it. A theme whose text could not be read is refused.
 */
export const APPEARANCE_GROUP: SettingsGroup<GroupValues<typeof APPEARANCE_FIELDS>> = {
  ...appearance,
  schema: z.preprocess(fromSavedAccent, appearance.schema),
};

/** The Public Home's blocks and custom links (ux-spec 6.3). Public: the Home reads it. The Home itself is built in step 3. */
export const HOMEPAGE_GROUP = defineGroup("homepage", "public", {
  blocks: homeBlocks(DEFAULT_HOME_BLOCKS),
  links: linkList([], MAX_HOME_LINKS),
});
