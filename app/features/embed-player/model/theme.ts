import { THEME_CHOICES, type ThemeChoice } from "../../../../core";

const KEY = "euno.embed.theme";

/** The frame theme of the last visit in this browser; "system" when there is none or storage is closed to the frame. */
export function keptTheme(): ThemeChoice {
  try {
    const kept = window.localStorage.getItem(KEY);
    return THEME_CHOICES.find((choice) => choice === kept) ?? "system";
  } catch {
    return "system";
  }
}

export function keepTheme(theme: ThemeChoice): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // A frame may be refused storage; the next visit starts from the system theme.
  }
}
