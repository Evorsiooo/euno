import {
  DEFAULT_ACCENT_CHROMA,
  DEFAULT_ACCENT_HUE,
  DEFAULT_HOME_BLOCKS,
  DEFAULT_THEME_CHOICE,
  MAX_ACCENT_CHROMA,
  MAX_HOME_LINKS,
  MIN_ACCENT_LABEL_CONTRAST,
  THEME_CHOICES,
  accentLabelContrast,
} from "../../core";
import { defineGroup, num } from "./fields";
import { choice, homeBlocks, linkList } from "./fieldsMore";

/**
 * The station's look (ux-spec 6.2): the accent colour and the default theme. Public, because every page applies it. Lightness
 * stays fixed in the tokens; the label on the accent must stay readable, so a hue and chroma that fail it are refused.
 */
export const APPEARANCE_GROUP = defineGroup(
  "appearance",
  "public",
  {
    accentHue: num(DEFAULT_ACCENT_HUE, 0, 360),
    accentChroma: num(DEFAULT_ACCENT_CHROMA, 0, MAX_ACCENT_CHROMA),
    themeDefault: choice(DEFAULT_THEME_CHOICE, THEME_CHOICES),
  },
  (v) => accentLabelContrast(v.accentHue, v.accentChroma) >= MIN_ACCENT_LABEL_CONTRAST,
);

/** The Public Home's blocks and custom links (ux-spec 6.3). Public: the Home reads it. The Home itself is built in step 3. */
export const HOMEPAGE_GROUP = defineGroup("homepage", "public", {
  blocks: homeBlocks(DEFAULT_HOME_BLOCKS),
  links: linkList([], MAX_HOME_LINKS),
});
