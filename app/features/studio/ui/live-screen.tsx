import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Button, IconButton } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Icon } from "../../../shared/ui/icons";
import { Avatar, Box, LevelBars } from "../../../shared/ui/media";
import { Notice } from "../../../shared/ui/notice";
import { TopBar } from "../../../shared/ui/top-bar";
import { Column, ColumnGroup, Panel, Workspace } from "../../../shared/ui/workspace";
import type { MicState } from "../model/mic";
import { endShow, studioDesk, studioMic, studioShow, useDjVoice, useMicLevel, useStudioDesk, useStudioMic, useStudioShow, CHANNEL_ID } from "../model/show";
import type { StudioState } from "../model/session";
import { keyHint, useShortcut, useShortcuts } from "../model/shortcuts";
import { useQueue } from "../model/useQueue";
import { useCohost } from "../model/cohostShow";
import { noLiveVoice } from "../model/voiceApi";
import { AddPanel } from "./add-panel";
import { CohostDesk, CohostList, CohostOffer } from "./cohost-panel";
import { Decks, DeskLibrary } from "./desk/decks";
import { LiveStatus } from "./on-air-bar";
import { PadsSection } from "./pads-section";
import { QueueSection } from "./queue-section";
import { ShortcutsSection } from "./shortcuts-section";
import { screenTimings } from "../../../entities/station/timings";

const MODE = "voice_over_autodj";

const MIC_REFUSED = "Microphone access is off. Allow it in your browser, then try again.";

const PROBLEM = {
  other_dj: "Another DJ is live. Ask them to finish, or ask an admin.",
  live_elsewhere: "You are already live in another tab or on another device.",
  failed: "Could not go live. Try again.",
  lost: "Your broadcast ended. Back on Auto-DJ.",
  rejoining: "Could not reach your broadcast. Trying again.",
} as const;

function OffAir({ show, isAdmin, schedule }: { show: Extract<StudioState, { phase: "off" }>; isAdmin: boolean; schedule: ReactNode }) {
  const mic = useStudioMic();
  const [noVoice, setNoVoice] = useState(false);
  useEffect(() => {
    let gone = false;
    void noLiveVoice(CHANNEL_ID).then((none) => {
      if (!gone) setNoVoice(none);
    });
    return () => {
      gone = true;
    };
  }, []);
  return (
    <div className="flex w-full max-w-180 min-w-0 flex-col gap-3 px-3 py-6 tablet:px-6">
      {mic === "refused" ? <Notice tone="error">{MIC_REFUSED}</Notice> : null}
      <CohostOffer />
      {show.problem === null ? null : <Notice tone={show.problem === "lost" ? "warn" : "error"}>{PROBLEM[show.problem]}</Notice>}
      <div className="flex min-w-0 flex-col gap-3 rounded-surface border border-line bg-surface p-5">
        <h2 className="text-title font-semibold break-anywhere">Ready when you are</h2>
        {noVoice ? (
          <Notice tone="warn">Live voice is not available. You can still run a show, but listeners hear music only.</Notice>
        ) : (
          <p className="break-anywhere text-fg-muted">Your microphone goes on air as soon as you press the button. Use headphones so the music does not echo into it. Until then, Auto-DJ plays.</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <ConfirmDialog
            trigger={
              <Button variant="primary" size="primary">
                <Icon name="mic" />
                Go live
              </Button>
            }
            title="Go live?"
            description={noVoice ? "Listeners will not hear you. They hear music." : "Listeners will hear you."}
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
      {schedule}
    </div>
  );
}

const isOpen = (mic: MicState) => mic === "live" || mic === "muted" || mic === "silenced";

/** A mic button to mute, unmute or open the microphone again: beside the DJ's name, and in the page bar once that is out of sight. */
function MicButton() {
  const mic = useStudioMic();
  const { on, keys } = useShortcuts();
  const muteKey = on && keys.mute ? keys.mute.toUpperCase() : null;
  if (!isOpen(mic)) {
    return <IconButton icon="mic-off" label="Turn microphone on" variant="strong" className="shrink-0" disabled={mic === "asking"} onClick={() => void studioMic.turnOn()} />;
  }
  return <IconButton icon={mic === "live" ? "mic" : "mic-off"} label={mic === "live" ? "Mute" : "Unmute"} variant={mic === "live" ? "secondary" : "strong"} className="shrink-0" {...keyHint(muteKey)} onClick={() => studioMic.toggleMute()} />;
}

/**
 * Whether a press on the middle of an element would reach it: not scrolled away, and not under the page bar or a
 * column's head. True until looked at.
 */
function useInSight(element: HTMLElement | null): boolean {
  const [inSight, setInSight] = useState(true);
  useEffect(() => {
    if (element === null) return undefined;
    const look = () => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      setInSight(hit !== null && element.contains(hit));
    };
    look();
    // A new notice or a resized window can move it without any scroll, so it is also looked at now and then.
    const timer = window.setInterval(look, screenTimings().livePageLookMs);
    window.addEventListener("scroll", look, { capture: true, passive: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("scroll", look, { capture: true });
    };
  }, [element]);
  return inSight;
}

/** The DJ, as listeners have them: who, what the microphone is doing, and its level. */
function OnAirPanel({ name, control }: { name: string; control: (element: HTMLElement | null) => void }) {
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
      <div className="@container min-w-0">
        <Box className="@max-cramped:flex-wrap">
          <Avatar name={name} talking={mic === "live" && level > 40} />
          <div className="flex min-w-0 flex-1 basis-24 flex-col">
            <span className="font-semibold break-anywhere">{name}</span>
            <span className="text-caption text-fg-muted">You · {state}</span>
          </div>
          <LevelBars level={level} />
          <span ref={control} className="flex shrink-0">
            <MicButton />
          </span>
        </Box>
      </div>
      <CohostList />
    </Panel>
  );
}

/** "Simple" or "DJ desk": what the middle of the live page is for. */
function ModeSwitch() {
  const { on, state } = useStudioDesk();
  const playing = state.decks.A.playing || state.decks.B.playing;
  const button = (desk: boolean, onClick?: () => void) => (
    <Button variant={on === desk ? "strong" : "secondary"} aria-pressed={on === desk} {...(onClick === undefined ? {} : { onClick })}>
      {desk ? "DJ desk" : "Simple"}
    </Button>
  );
  return (
    <div role="group" aria-label="Mode" className="flex shrink-0 gap-1">
      {on && playing ? (
        <ConfirmDialog
          trigger={button(false)}
          title="Back to Simple?"
          description="The decks stop for listeners, and the last few seconds you said may not be heard."
          confirmLabel="Stop the decks"
          cancelLabel="Stay on the desk"
          tone="primary"
          onConfirm={() => studioDesk.setOn(false)}
        />
      ) : (
        button(false, () => studioDesk.setOn(false))
      )}
      {button(true, () => studioDesk.setOn(true))}
    </div>
  );
}

/** The end of the page bar: End broadcast, alone there so it is never pressed in place of Mute. */
function LiveActions({ show }: { show: Extract<StudioState, { phase: "live" }> }) {
  const mic = useStudioMic();
  // Listened for here, which is on screen for the whole show wherever the button is.
  const ending = useStudioDesk().ending || show.ending;
  useShortcut("mute", () => {
    if (isOpen(mic)) studioMic.toggleMute();
  });
  return (
    <>
      <ConfirmDialog
        trigger={
          <Button variant="end" className="ml-1" disabled={ending}>
            {ending ? "Ending" : "End broadcast"}
          </Button>
        }
        title="End your broadcast?"
        description="Listeners will hear Auto-DJ music."
        confirmLabel="End broadcast"
        cancelLabel="Keep broadcasting"
        tone="primary"
        onConfirm={() => void endShow()}
      />
    </>
  );
}

/** The live desk: who is on and the pads, beside the music and the Library to add from. */
function Desk({ show, name, curator, control, onAir, panels }: { onAir: ReactNode; panels: ReactNode; show: Extract<StudioState, { phase: "live" }>; name: string; curator: boolean; control: (element: HTMLElement | null) => void }) {
  const queue = useQueue();
  const { on } = useStudioDesk();
  const add = (trackId: string, position: "next" | "end") => queue.change({ type: "autodj.queue", payload: { trackId, position } });
  const who = (
    <div key="who" className="flex min-w-0 flex-col border-t border-line first:border-t-0">
      <OnAirPanel name={name} control={control} />
      {onAir}
    </div>
  );
  const pads = <PadsSection key="pads" curator={curator} />;
  return (
    <>
      {show.commandFailed ? <Notice tone="error" className="rounded-none">That did not work. Try again.</Notice> : null}
      <Workspace {...(on ? { desk: true } : {})}>
        {/* Keyed, so switching moves them without starting the pads or the Library over. The desk puts the decks first. */}
        {on ? deskColumns({ who, pads: <PadsSection key="pads" curator={curator} noticeLast />, panels }) : simpleColumns({ who, pads, panels, queue: <QueueSection state={queue} />, adding: <AddPanel onAdd={add} /> })}
      </Workspace>
    </>
  );
}

type Parts = { who: ReactNode; pads: ReactNode; panels: ReactNode };

/** The columns of each way of running a show, keyed alike so that what is in both stays as it is across the switch. */
function simpleColumns({ who, pads, panels, queue, adding }: Parts & { queue: ReactNode; adding: ReactNode }) {
  return [
    <Column key="side" className="tablet:w-70 tablet:shrink-0 tablet:overflow-y-auto tablet:border-r tablet:border-b-0 desktop:w-pane">
      {[who, pads]}
      <ShortcutsSection key="shortcuts" />
    </Column>,
    <ColumnGroup key="group">
      <Column key="music" className="desktop:basis-0 desktop:grow-3">
        {[<Fragment key="main">{queue}</Fragment>, <Fragment key="panels">{panels}</Fragment>]}
      </Column>
      <Column key="add" className="desktop:basis-0 desktop:grow-2">{adding}</Column>
    </ColumnGroup>,
  ];
}

/** The desk: the decks first, then the Library, and beside it the pads (played mid-show) and who is on air. */
function deskColumns({ who, pads, panels }: Parts) {
  return [
    <ColumnGroup key="group" desk>
      {/* The modules' panels keep their place in this column across the switch, so nothing half typed is lost. */}
      <Column key="music" className="desk-decks">
        {[<Fragment key="main"><Decks /></Fragment>, <Fragment key="panels">{panels}</Fragment>]}
      </Column>
      <Column key="add" className="desk-library">
        <DeskLibrary />
      </Column>
    </ColumnGroup>,
    <Column key="side" className="desk-side">
      {[pads, who]}
      <ShortcutsSection key="shortcuts" />
    </Column>,
  ];
}

/** The Studio's Live page: going live, running the show and ending it. */
/**
 * What a DJ handles during a show besides the desk: `onAir` belongs with who is on air, `panels` under the music. Both
 * are above the schedule while off air.
 */
export function LiveScreen({ isAdmin, curator = isAdmin, name, onAir, panels, schedule }: { isAdmin: boolean; /** May change the Library, so an empty pad board can send them there. */ curator?: boolean; name: string; onAir?: ReactNode; panels?: ReactNode; schedule?: ReactNode }) {
  const show = useStudioShow();
  const [micControl, setMicControl] = useState<HTMLElement | null>(null);
  // Mute moves beside the title while the one on the DJ's card cannot be pressed: far from End broadcast.
  const micInSight = useInSight(micControl);
  const cohosting = useCohost().phase === "in" && show.phase === "off";
  return (
    <div className={show.phase === "live" ? "flex min-w-0 flex-1 flex-col tablet:h-under-onair tablet:flex-none" : "flex min-w-0 flex-1 flex-col"}>
      <TopBar
        title="Live"
        pinned={show.phase === "live"}
        tools={
          show.phase === "live" ? (
            <>
              <LiveStatus show={show} />
              <ModeSwitch />
            </>
          ) : (
            <span className="max-w-full min-w-0 rounded-pill bg-surface-muted px-3 py-1 text-caption font-semibold break-anywhere text-fg-muted">{show.phase === "starting" ? "Getting ready" : cohosting ? "CO-HOSTING" : "OFF AIR"}</span>
          )
        }
        {...(show.phase === "live" ? { beside: micInSight ? null : <MicButton />, end: <LiveActions show={show} />, apart: true } : {})}
      />
      {show.phase === "live" ? <Desk show={show} name={name} curator={curator} control={setMicControl} onAir={<div className="flex min-w-0 flex-col border-b border-line px-4 empty:hidden">{onAir}</div>} panels={<div className="desk-panels flex min-w-0 flex-col border-t border-line px-4 empty:hidden">{panels}</div>} /> : cohosting ? <CohostDesk name={name} /> : show.phase === "off" ? <OffAir show={show} isAdmin={isAdmin} schedule={
        <>
          {onAir}
          {panels}
          {schedule}
        </>
      } /> : null}
    </div>
  );
}
