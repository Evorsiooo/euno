import { useLayoutEffect } from "react";
import type { ReactNode } from "react";
import { useEmbed } from "../model/useEmbed";
import { useNextShow } from "../model/useNextShow";
import { hasKeptTheme, keptTheme, keepTheme } from "../model/theme";
import { EmbedPlayer } from "./embed-player";

/** The embed frame's content: the now-playing row, with the frame's own theme from the `embed` settings. */
export function EmbedFrame({ play }: { play?: ReactNode }) {
  const { state, settings, settled, answered, retry } = useEmbed();
  const next = useNextShow();
  useLayoutEffect(() => {
    // Until the settings answer, the theme of the last visit stands, so a dark frame does not show light first.
    const theme = settled ? settings.theme : keptTheme();
    if (settled) keepTheme(theme);
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [settings.theme, settled]);
  const known = answered || hasKeptTheme();
  // A first visit stays blank, background too, until the theme is known, so a dark frame never shows light first.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (known) delete root.dataset.embedPending;
    else root.dataset.embedPending = "";
    return () => void delete root.dataset.embedPending;
  }, [known]);
  return (
    <div className={known ? "min-w-0" : "invisible min-w-0"}>
      <EmbedPlayer state={state} next={next} onRetry={retry} play={play} />
    </div>
  );
}
