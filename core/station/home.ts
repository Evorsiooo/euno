/** The blocks of the Public Home an admin can switch on or off and order (ux-spec 3.2). A new block needs a line here and in the Homepage page. */
export const HOME_BLOCK_IDS = ["live", "nowPlaying", "upNext", "recent", "links"] as const;
export type HomeBlockId = (typeof HOME_BLOCK_IDS)[number];

export interface HomeBlockSetting {
  readonly id: HomeBlockId;
  readonly enabled: boolean;
}

/** Where a fresh station starts: every block on, in the order of the spec. */
// "Up next" starts off: the whole schedule is further down the same page, so it would say the same shows twice.
export const DEFAULT_HOME_BLOCKS: readonly HomeBlockSetting[] = HOME_BLOCK_IDS.map((id) => ({ id, enabled: id !== "upNext" }));

export interface HomeLink {
  readonly label: string;
  readonly url: string;
}

/** Most custom links the Home can show. A safety bound, not a design limit. */
export const MAX_HOME_LINKS = 12;
/** Longest link label and web address (characters). */
export const MAX_LINK_LABEL = 60;
export const MAX_LINK_URL = 300;

export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export const DEFAULT_THEME_CHOICE: ThemeChoice = "system";

/** The type presets a station can choose. Every font is bundled with the app or already on the device. */
export const TYPE_CHOICES = ["standard", "plain", "device"] as const;
export type TypeChoice = (typeof TYPE_CHOICES)[number];
export const DEFAULT_TYPE_CHOICE: TypeChoice = "standard";
