import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import { Strip } from "../../../shared/ui/strip";
import { TopBar } from "../../../shared/ui/top-bar";
import { studioMic, studioShow, useDjVoice, useStudioMic, useStudioShow } from "../model/show";
import type { StudioState } from "../model/session";
import { PadsSection } from "./pads-section";
import { QueueSection } from "./queue-section";

const MODE = "voice_over_autodj";

const MIC_REFUSED = "Microphone access is off. Allow it in your browser, then try again.";

const PROBLEM = {
  other_dj: "Another DJ is live. Ask them to finish, or ask an admin.",
  live_elsewhere: "You are already live in another tab or on another device.",
  failed: "Could not go live. Try again.",
  lost: "Your broadcast ended. Back on Auto-DJ.",
  rejoining: "Could not reach your broadcast. Trying again.",
} as const;

function OffAir({ show, isAdmin }: { show: Extract<StudioState, { phase: "off" }>; isAdmin: boolean }) {
  const mic = useStudioMic();
  return (
    <Section title="Go live" description="Talk over the station's music.">
      {mic === "refused" ? <Notice tone="error">{MIC_REFUSED}</Notice> : null}
      {show.problem === null ? null : <Notice tone={show.problem === "lost" ? "warn" : "error"}>{PROBLEM[show.problem]}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <ConfirmDialog
          trigger={<Button variant="primary">Go live</Button>}
          title="Go live?"
          description="Listeners will hear you."
          confirmLabel="Go live"
          cancelLabel="Cancel"
          tone="primary"
          onConfirm={() => void studioMic.goLive(() => studioShow.goLive(MODE))}
        />
        {isAdmin && show.problem === "other_dj" ? (
          <ConfirmDialog
            trigger={<Button variant="secondary">Take over</Button>}
            title={show.otherDj === undefined ? "Take over?" : `Take over from ${show.otherDj}?`}
            description="Their broadcast ends now."
            confirmLabel="Take over"
            cancelLabel="Cancel"
            onConfirm={() => void studioMic.goLive(() => studioShow.takeOver(MODE))}
          />
        ) : null}
      </div>
    </Section>
  );
}

/** The one main button while on air, and what the voice is doing. */
function Mic() {
  const mic = useStudioMic();
  const voice = useDjVoice();
  return (
    <Section title="Microphone">
      {mic === "refused" ? <Notice tone="error">{MIC_REFUSED}</Notice> : null}
      {mic === "silenced" ? <Notice tone="warn">Music resumed after silence. Unmute to go back on air.</Notice> : null}
      {voice.listenersPaused ? <Notice tone="warn">Live voice is paused. Listeners hear music.</Notice> : null}
      {voice.status === "reconnecting" ? <Notice tone="warn">Reconnecting voice</Notice> : null}
      {voice.status === "unavailable" ? <Notice tone="warn">Live voice is not available. Listeners hear music.</Notice> : null}
      <div>
        {mic === "live" || mic === "muted" || mic === "silenced" ? (
          <Button variant="primary" onClick={() => studioMic.toggleMute()}>
            {mic === "live" ? "Mute" : "Unmute"}
          </Button>
        ) : (
          <Button variant="primary" disabled={mic === "asking"} onClick={() => void studioMic.turnOn()}>
            Turn microphone on
          </Button>
        )}
      </div>
    </Section>
  );
}

/** End broadcast sits last on the page, apart from everything a DJ presses during a show. */
function OnAir({ show }: { show: Extract<StudioState, { phase: "live" }> }) {
  return (
    <Section title="End broadcast" description="Leaving this page or closing the tab does not end your show.">
      {show.commandFailed ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      <div>
        <ConfirmDialog
          trigger={
            <Button variant="secondary" disabled={show.ending}>
              {show.ending ? "Ending" : "End broadcast"}
            </Button>
          }
          title="End your broadcast?"
          description="Listeners will hear Auto-DJ music."
          confirmLabel="End broadcast"
          cancelLabel="Keep broadcasting"
          tone="primary"
          onConfirm={() => void studioShow.end()}
        />
      </div>
    </Section>
  );
}

/** The Studio's Live page: going live and ending the show. While live, the On air bar above is its state strip. */
export function LiveScreen({ isAdmin }: { isAdmin: boolean }) {
  const show = useStudioShow();
  return (
    <>
      <TopBar title="Live" />
      {show.phase === "live" ? null : (
        <Strip aria-label="Broadcast state" role="group">
          <span className="rounded-pill border border-line-strong px-3 py-1 text-caption font-semibold">{show.phase === "starting" ? "Getting ready" : "OFF AIR"}</span>
        </Strip>
      )}
      <div className={show.phase === "live" ? "min-w-0 px-3 tablet:px-6 desktop:max-w-300" : "min-w-0 max-w-180 px-3 tablet:px-6"}>
        {show.phase === "live" ? (
          <>
            <Mic />
            {/* Queue left and pads right on a wide screen; one column in that order on a phone. */}
            <div className="grid min-w-0 items-start border-b border-line desktop:grid-cols-5 desktop:gap-6">
              <div className="min-w-0 border-b border-line desktop:col-span-3 desktop:border-b-0">
                <QueueSection />
              </div>
              <div className="min-w-0 desktop:col-span-2">
                <PadsSection />
              </div>
            </div>
            <OnAir show={show} />
          </>
        ) : show.phase === "off" ? <OffAir show={show} isAdmin={isAdmin} /> : null}
      </div>
    </>
  );
}
