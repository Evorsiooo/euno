import { Button } from "../../../shared/ui/button";
import { IconButton } from "../../../shared/ui/button";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { cohost, useCohost, useCohostVoice } from "../model/cohostShow";
import type { MicState } from "../model/mic";
import type { StudioState } from "../model/session";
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

type Live = Extract<StudioState, { phase: "live" }>;

/**
 * ON AIR, how long, and what the voice is doing: in the bar on every other page, and in the Live page's own page bar.
 * The words about the connection are announced once; the countdown beside them is not read out every second.
 */
export function LiveStatus({ show }: { show: Live }) {
  const now = useNow(true);
  const mic = useStudioMic();
  const voice = useDjVoice();
  const lost = show.reconnectUntilMs !== null;
  return (
    <div data-testid="live-status" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <StatusBadge signal="on-air" className="shrink-0 whitespace-nowrap">ON AIR</StatusBadge>
      {lost ? (
        <p className="min-w-0 text-caption font-semibold" aria-hidden="true">
          Connection lost. Returning in <span className="tabular-nums">{clockText((show.reconnectUntilMs ?? now) - now)}</span>
        </p>
      ) : (
        <>
          <span className="shrink-0 tabular-nums">{clockText(now - show.sinceMs)}</span>
          <span className="min-w-0 text-caption font-semibold text-fg-muted">{micText(mic, voice.status)}</span>
        </>
      )}
      <p role="status" className="sr-only">{lost ? "Connection lost." : "You are on air."}</p>
    </div>
  );
}

/** `short`: on a phone only "Studio" is shown, to leave room for what the microphone is doing. */
function ReturnLink({ onReturn, short = false }: { onReturn: () => void; short?: boolean }) {
  return (
    <a
      href="/studio"
      className="ml-auto shrink-0 font-semibold underline"
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        onReturn();
      }}
    >
      <span className={short ? "sr-only tablet:not-sr-only" : undefined}>Return to </span>Studio
    </a>
  );
}

/** A co-host's microphone is on air too: every other page says so, with the mute beside it. */
function CohostBar({ muted, onReturn }: { muted: boolean; onReturn: () => void }) {
  const voice = useCohostVoice();
  return (
    <div data-onair className="sticky top-0 z-3 flex h-bar min-w-0 items-center gap-2 border-b border-line bg-surface px-3 tablet:gap-3 tablet:px-5">
      <StatusBadge signal="on-air" className="shrink-0">CO-HOSTING</StatusBadge>
      <span role="status" className="min-w-0 truncate text-caption font-semibold text-fg-muted">{micText(muted ? "muted" : "live", voice.status)}</span>
      <IconButton label={muted ? "Unmute" : "Mute"} icon={muted ? "mic-off" : "mic"} variant="quiet" onClick={() => cohost.toggleMute()} />
      <ReturnLink onReturn={onReturn} short />
    </div>
  );
}

/**
 * The bar on every page while this person is live or co-hosting, with the way back to the Studio. The Studio's Live page is the
 * one place without it: its page bar says the same.
 */
export function OnAirBar({ showReturn, onReturn }: { showReturn: boolean; onReturn: () => void }) {
  const show = useStudioShow();
  const { phase, muted } = useCohost();
  if (!showReturn) return null;
  if (phase === "in" && show.phase === "off") return <CohostBar muted={muted} onReturn={onReturn} />;
  // The Live page says this itself; every other page needs telling that the show is over.
  if (show.phase === "off" && show.problem === "lost") {
    return (
      <div data-onair className="sticky top-0 z-3 flex h-bar min-w-0 items-center gap-3 border-b border-line bg-warn-soft px-3 tablet:px-5">
        <p role="status" className="min-w-0 text-caption font-semibold">Your broadcast ended. Back on Auto-DJ.</p>
        <Button variant="secondary" className="ml-auto shrink-0" onClick={() => studioShow.dismiss()}>Dismiss</Button>
      </div>
    );
  }
  if (show.phase !== "live") return null;
  return (
    <div data-onair className="sticky top-0 z-3 flex min-h-bar min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-1 tablet:px-5">
      <LiveStatus show={show} />
      <ReturnLink onReturn={onReturn} />
    </div>
  );
}
