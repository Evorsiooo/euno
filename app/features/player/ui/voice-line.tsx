import { useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { voiceWords, type VoiceState } from "../model/wording";

/** The live voice, as the widget hands it over. The player does not know how voice works. */
export type VoiceControls = {
  readonly status: VoiceState;
  readonly isBlocked: () => boolean;
  readonly resume: () => void;
};

/** Re-renders once a second while something on screen changes with time. */
export function useSecondTick(active: boolean): void {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1_000);
    return () => window.clearInterval(id);
  }, [active]);
}

/** The voice line, with a button when the browser needs a tap before it plays the voice. */
export function VoiceLine({ voice, className }: { voice: VoiceControls; className: string }) {
  // The browser tells nobody when it blocks or allows the voice, so look again every second while voice is live.
  useSecondTick(voice.status === "live");
  const words = voiceWords(voice.status);
  if (words === null) return null;
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-2 ${className}`}>
      <p className="min-w-0 text-caption text-fg-muted break-anywhere" role="status">
        {words}
      </p>
      {voice.status === "live" && voice.isBlocked() ? (
        <Button variant="secondary" onClick={voice.resume}>
          Turn on voice
        </Button>
      ) : null}
    </div>
  );
}
