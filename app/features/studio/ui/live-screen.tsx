import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Icon } from "../../../shared/ui/icons";
import { Avatar, Box, LevelBars } from "../../../shared/ui/media";
import { Notice } from "../../../shared/ui/notice";
import { TopBar } from "../../../shared/ui/top-bar";
import { Column, ColumnGroup, Panel, Workspace } from "../../../shared/ui/workspace";
import type { MicState } from "../model/mic";
import { studioMic, studioShow, useDjVoice, useMicLevel, useStudioMic, useStudioShow } from "../model/show";
import type { StudioState } from "../model/session";
import { keyHint, useShortcut } from "../model/shortcuts";
import { useQueue } from "../model/useQueue";
import { AddPanel } from "./add-panel";
import { LiveStatus } from "./on-air-bar";
import { PadsSection } from "./pads-section";
import { QueueSection } from "./queue-section";
import { ShortcutsSection } from "./shortcuts-section";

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
    <div className="mx-auto flex w-full max-w-180 min-w-0 flex-col gap-3 px-3 py-6 tablet:px-6">
      {mic === "refused" ? <Notice tone="error">{MIC_REFUSED}</Notice> : null}
      {show.problem === null ? null : <Notice tone={show.problem === "lost" ? "warn" : "error"}>{PROBLEM[show.problem]}</Notice>}
      <div className="flex min-w-0 flex-col gap-3 rounded-surface border border-line bg-surface p-5">
        <h2 className="text-title font-semibold break-anywhere">Ready when you are</h2>
        <p className="break-anywhere text-fg-muted">Your microphone goes on air as soon as you press the button. Use headphones so the music does not echo into it. Until then, Auto-DJ plays.</p>
        <div className="flex flex-wrap items-center gap-3">
          <ConfirmDialog
            trigger={
              <Button variant="primary" size="primary">
                <Icon name="mic" />
                Go live
              </Button>
            }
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
      </div>
    </div>
  );
}

const isOpen = (mic: MicState) => mic === "live" || mic === "muted" || mic === "silenced";

/** The DJ, as listeners have them: who, what the microphone is doing, and its level. */
function OnAirPanel({ name }: { name: string }) {
  const mic = useStudioMic();
  const voice = useDjVoice();
  const level = useMicLevel(mic === "live");
  const state = mic === "live" ? (voice.status === "live" ? "mic live" : "mic open") : isOpen(mic) ? "muted" : "mic off";
  return (
    <Panel title="On air">
      {mic === "refused" ? <Notice tone="error">{MIC_REFUSED}</Notice> : null}
      {mic === "silenced" ? <Notice tone="warn">Music resumed after silence. Unmute to go back on air.</Notice> : null}
      {voice.listenersPaused ? <Notice tone="warn">Live voice is paused. Listeners hear music.</Notice> : null}
      {voice.status === "reconnecting" ? <Notice tone="warn">Reconnecting voice</Notice> : null}
      {voice.status === "unavailable" ? <Notice tone="warn">Live voice is not available. Listeners hear music.</Notice> : null}
      <Box>
        <Avatar name={name} talking={mic === "live" && level > 40} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold break-anywhere">{name}</span>
          <span className="text-caption text-fg-muted">You · {state}</span>
        </div>
        <LevelBars level={level} />
      </Box>
    </Panel>
  );
}

/** Mute and End broadcast, at the end of the page bar. */
function LiveActions({ show }: { show: Extract<StudioState, { phase: "live" }> }) {
  const mic = useStudioMic();
  const muteKey = useShortcut("mute", () => {
    if (isOpen(mic)) studioMic.toggleMute();
  });
  return (
    <>
      {isOpen(mic) ? (
        <Button variant={mic === "live" ? "secondary" : "strong"} {...keyHint(muteKey)} onClick={() => studioMic.toggleMute()}>
          <Icon name={mic === "live" ? "mic" : "mic-off"} />
          {mic === "live" ? "Mute" : "Unmute"}
        </Button>
      ) : (
        <Button variant="strong" disabled={mic === "asking"} onClick={() => void studioMic.turnOn()}>
          Turn microphone on
        </Button>
      )}
      <ConfirmDialog
        trigger={
          <Button variant="end" className="ml-1" disabled={show.ending}>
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
    </>
  );
}

/** The live desk: who is on and the pads, beside the music and the Library to add from. */
function Desk({ show, name }: { show: Extract<StudioState, { phase: "live" }>; name: string }) {
  const queue = useQueue();
  return (
    <>
      {show.commandFailed ? <Notice tone="error" className="rounded-none">That did not work. Try again.</Notice> : null}
      <Workspace>
        <Column className="tablet:w-70 tablet:shrink-0 tablet:overflow-y-auto tablet:border-r tablet:border-b-0 desktop:w-pane">
          <OnAirPanel name={name} />
          <PadsSection />
          <ShortcutsSection />
        </Column>
        <ColumnGroup>
          <Column className="desktop:flex-1 desktop:basis-0">
            <QueueSection state={queue} />
          </Column>
          <Column className="desktop:flex-1 desktop:basis-0">
            <AddPanel onAdd={(trackId, position) => queue.change({ type: "autodj.queue", payload: { trackId, position } })} />
          </Column>
        </ColumnGroup>
      </Workspace>
    </>
  );
}

/** The Studio's Live page: going live, running the show and ending it. */
export function LiveScreen({ isAdmin, name }: { isAdmin: boolean; name: string }) {
  const show = useStudioShow();
  return (
    <div className={show.phase === "live" ? "flex min-w-0 flex-1 flex-col tablet:h-under-onair tablet:flex-none" : "flex min-w-0 flex-1 flex-col"}>
      <TopBar
        title="Live"
        pinned={show.phase === "live"}
        tools={
          show.phase === "live" ? (
            <LiveStatus show={show} />
          ) : (
            <span className="max-w-full min-w-0 rounded-pill bg-surface-muted px-3 py-1 text-caption font-semibold break-anywhere text-fg-muted">{show.phase === "starting" ? "Getting ready" : "OFF AIR"}</span>
          )
        }
        {...(show.phase === "live" ? { end: <LiveActions show={show} /> } : {})}
      />
      {show.phase === "live" ? <Desk show={show} name={name} /> : show.phase === "off" ? <OffAir show={show} isAdmin={isAdmin} /> : null}
    </div>
  );
}
