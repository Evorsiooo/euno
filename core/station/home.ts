/** The blocks of the Public Home an admin can switch on or off and order (ux-spec 3.2). A new block needs a line here and in the Homepage page. */
export const HOME_BLOCK_IDS = ["live", "nowPlaying", "upNext", "recent", "links"] as const;
export type HomeBlockId = (typeof HOME_BLOCK_IDS)[number];

export interface HomeBlockSetting {
  readonly id: HomeBlockId;
  readonly enabled: boolean;
}

/** Where a fresh station starts: every block on, in the order of the spec. */
export const DEFAULT_HOME_BLOCKS: readonly HomeBlockSetting[] = HOME_BLOCK_IDS.map((id) => ({ id, enabled: true }));

export interface HomeLink {
  readonly label: string;
  readonly url: string;
}

/** Most custom links the Home can show. A safety bound, not a design limit. */
export const MAX_HOME_LINKS = 12;
/** Longest link label and web address (characters). */
export const MAX_LINK_LABEL = 60;
export const MAX_LINK_URL = 300;

export const DEFAULT_ACCENT_HUE = 135;
export const DEFAULT_ACCENT_CHROMA = 0.165;
/** Highest chroma the picker may save (tokens.test.ts sweeps the hues at this value). */
export const MAX_ACCENT_CHROMA = 0.17;
export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export const DEFAULT_THEME_CHOICE: ThemeChoice = "system";

/** The type presets a station can choose. Every font is bundled with the app or already on the device. */
export const TYPE_CHOICES = ["standard", "plain", "device"] as const;
export type TypeChoice = (typeof TYPE_CHOICES)[number];
export const DEFAULT_TYPE_CHOICE: TypeChoice = "standard";
