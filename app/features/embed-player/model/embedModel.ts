import { THEME_CHOICES, type ThemeChoice } from "../../../../core";
import { field } from "../../../entities/session/json";

export type NowPlayingMode = "live" | "auto_dj" | "offline";
const MODES: readonly NowPlayingMode[] = ["live", "auto_dj", "offline"];

/** What the frame shows of the now-playing answer. */
export type NowPlayingView = {
  readonly mode: NowPlayingMode;
  readonly title: string | null;
  readonly artist: string | null;
  readonly voiceLive: boolean;
};

/** The frame's own settings (the public `embed` group), with the seed values it falls back to. */
export type EmbedSettings = { readonly pollIntervalSeconds: number; readonly theme: ThemeChoice };
export const EMBED_FALLBACK: EmbedSettings = { pollIntervalSeconds: 15, theme: "system" };

/** Reads the now-playing answer. Null when it does not have the expected shape. Exported for tests. */
export function viewFromAnswer(body: unknown): NowPlayingView | null {
  const mode = MODES.find((m) => m === field(body, "nowPlaying", "mode"));
  const voiceLive = field(body, "nowPlaying", "voiceLive");
  if (mode === undefined || typeof voiceLive !== "boolean") return null;
  const title = field(body, "nowPlaying", "track", "title");
  const artist = field(body, "nowPlaying", "track", "artist");
  return {
    mode,
    title: typeof title === "string" && title.trim() !== "" ? title : null,
    artist: typeof artist === "string" && artist.trim() !== "" ? artist : null,
    voiceLive,
  };
}

/** Reads the frame's settings from the public settings answer; a missing or out-of-range value keeps its fallback. */
export function embedFromAnswer(body: unknown): EmbedSettings {
  const seconds = field(body, "settings", "embed", "pollIntervalSeconds");
  const theme = THEME_CHOICES.find((choice) => choice === field(body, "settings", "embed", "theme"));
  return {
    pollIntervalSeconds: typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 5 && seconds <= 300 ? seconds : EMBED_FALLBACK.pollIntervalSeconds,
    theme: theme ?? EMBED_FALLBACK.theme,
  };
}
