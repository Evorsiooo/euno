import { useEffect } from "react";
import type { ReactNode } from "react";
import { useEmbed } from "../model/useEmbed";
import { EmbedPlayer } from "./embed-player";

/** The embed frame's content: the now-playing row, with the frame's own theme from the `embed` settings. */
export function EmbedFrame({ play }: { play?: ReactNode }) {
  const { state, settings, retry } = useEmbed();
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "system") delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
  }, [settings.theme]);
  return (
    <div className="min-w-0">
      <EmbedPlayer state={state} onRetry={retry} play={play} />
    </div>
  );
}
