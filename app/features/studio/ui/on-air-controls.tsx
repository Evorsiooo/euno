import { IconButton } from "../../../shared/ui/button";
import { LevelBars } from "../../../shared/ui/media";
import { Notice, type NoticeTone } from "../../../shared/ui/notice";
import type { MicState } from "../model/mic";
import { studioMic, useDjVoice, useMicLevel, useStudioMic } from "../model/show";
import { keyHint, useShortcuts } from "../model/shortcuts";

export const MIC_REFUSED = "Microphone access is off. Allow it in your browser, then try again.";

export const isOpen = (mic: MicState) => mic === "live" || mic === "muted" || mic === "silenced";

/** The DJ's microphone in the page bar, far from End broadcast: mute, unmute or open it again, with its level. */
export function MicControl() {
  const mic = useStudioMic();
  const level = useMicLevel(mic === "live");
  const { on, keys } = useShortcuts();
  const muteKey = on && keys.mute ? keys.mute.toUpperCase() : null;
  return (
    <div className="flex shrink-0 items-center gap-2">
      {isOpen(mic) ? (
        <IconButton icon={mic === "live" ? "mic" : "mic-off"} label={mic === "live" ? "Mute" : "Unmute"} variant={mic === "live" ? "secondary" : "strong"} {...keyHint(muteKey)} onClick={() => studioMic.toggleMute()} />
      ) : (
        <IconButton icon="mic-off" label="Turn microphone on" variant="strong" disabled={mic === "asking"} onClick={() => void studioMic.turnOn()} />
      )}
      <LevelBars level={level} />
    </div>
  );
}

type Problem = { readonly tone: NoticeTone; readonly words: string };

/** The one thing most in need of saying: what stops the DJ being heard comes before what only says they are muted. */
function problemOf(commandFailed: boolean, mic: MicState, voice: ReturnType<typeof useDjVoice>, endsSoon: string | null): Problem | null {
  if (commandFailed) return { tone: "error", words: "That did not work. Try again." };
  if (mic === "refused") return { tone: "error", words: MIC_REFUSED };
  if (voice.status === "unavailable") return { tone: "warn", words: "Live voice is not available. Listeners hear music." };
  if (voice.listenersPaused) return { tone: "warn", words: "Live voice is paused. Listeners hear music." };
  if (mic === "silenced") return { tone: "warn", words: "Music resumed after silence. Unmute to go back on air." };
  return endsSoon === null ? null : { tone: "warn", words: endsSoon };
}

/** A single line under the page bar, never a stack of them. */
export function LiveAlert({ commandFailed, endsSoon }: { commandFailed: boolean; endsSoon: string | null }) {
  const problem = problemOf(commandFailed, useStudioMic(), useDjVoice(), endsSoon);
  if (problem === null) return null;
  return (
    <Notice tone={problem.tone} className="live-alert shrink-0 px-4 py-2">
      {problem.words}
    </Notice>
  );
}
