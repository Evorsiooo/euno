import { Button } from "../../../shared/ui/button";
import { StatusBadge } from "../../../shared/ui/status-badge";
import type { MicState } from "../model/mic";
import { clockText, studioShow, useDjVoice, useNow, useStudioMic, useStudioShow } from "../model/show";
import type { DjVoiceStatus } from "../model/voice";

/** Says "Mic live" only when the voice is really going out. */
function micText(mic: MicState, voice: DjVoiceStatus): string {
  if (mic === "muted" || mic === "silenced") return "Muted";
  if (mic !== "live") return "Mic off";
  if (voice === "live") return "Mic live";
  if (voice === "reconnecting") return "Reconnecting voice";
  return voice === "unavailable" ? "Voice off" : "Connecting voice";
}

/**
 * The bar on every page while this person is live: ON AIR, the time, and the way back to the Studio.
 * The words about the connection are announced once; the countdown beside them is not read out every second.
 */
export function OnAirBar({ showReturn, onReturn }: { showReturn: boolean; onReturn: () => void }) {
  const show = useStudioShow();
  const now = useNow(show.phase === "live");
  const mic = useStudioMic();
  const voice = useDjVoice();
  // The Live page says this itself; every other page needs telling that the show is over.
  if (show.phase === "off" && show.problem === "lost" && showReturn) {
    return (
      <div data-onair className="sticky top-0 z-3 flex h-bar min-w-0 items-center gap-3 border-b border-line bg-warn-soft px-3 tablet:px-5">
        <p role="status" className="min-w-0 text-caption font-semibold">Your broadcast ended. Back on Auto-DJ.</p>
        <Button variant="secondary" className="ml-auto shrink-0" onClick={() => studioShow.dismiss()}>Dismiss</Button>
      </div>
    );
  }
  if (show.phase !== "live") return null;
  const lost = show.reconnectUntilMs !== null;
  return (
    <div data-onair className="sticky top-0 z-3 flex h-bar min-w-0 items-center gap-3 border-b border-line bg-surface px-3 tablet:px-5">
      <StatusBadge signal="on-air" className="shrink-0">ON AIR</StatusBadge>
      {lost ? (
        <p className="min-w-0 text-caption font-semibold" aria-hidden="true">
          Connection lost. Returning in <span className="tabular-nums">{clockText((show.reconnectUntilMs ?? now) - now)}</span>
        </p>
      ) : (
        <span className="shrink-0 tabular-nums">{clockText(now - show.sinceMs)}</span>
      )}
      {lost ? null : (
        <span className="min-w-0 truncate text-caption font-semibold">{micText(mic, voice.status)}</span>
      )}
      <p role="status" className="sr-only">{lost ? "Connection lost." : "You are on air."}</p>
      {showReturn ? (
        <a
          href="/studio"
          className="ml-auto shrink-0 font-semibold underline"
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            onReturn();
          }}
        >
          Return to Studio
        </a>
      ) : null}
    </div>
  );
}
