import { useLayoutEffect } from "react";
import type { ReactNode } from "react";
import { useEmbed } from "../model/useEmbed";
import { useNextShow } from "../model/useNextShow";
import { keptTheme, keepTheme } from "../model/theme";
import { EmbedPlayer } from "./embed-player";

/** The embed frame's content: the now-playing row, with the frame's own theme from the `embed` settings. */
export function EmbedFrame({ play }: { play?: ReactNode }) {
  const { state, settings, settled, retry } = useEmbed();
  const next = useNextShow();
  useLayoutEffect(() => {
    // Until the settings answer, the theme of the last visit stands, so a dark frame does not show light first.
    const theme = settled ? settings.theme : keptTheme();
    if (settled) keepTheme(theme);
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [settings.theme, settled]);
  return (
    <div className="min-w-0">
      <EmbedPlayer state={state} next={next} onRetry={retry} play={play} />
    </div>
  );
}
