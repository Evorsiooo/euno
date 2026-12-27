import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Icon } from "../../../shared/ui/icons";
import { Notice } from "../../../shared/ui/notice";
import { TopBar } from "../../../shared/ui/top-bar";
import { endShow, studioDesk, studioMic, studioShow, useStudioDesk, useStudioMic, useStudioShow, CHANNEL_ID } from "../model/show";
import type { StudioState } from "../model/session";
import { useShortcut } from "../model/shortcuts";
import { useSlot, type Slot } from "../model/slot";
import { useCohost } from "../model/cohostShow";
import { noLiveVoice } from "../model/voiceApi";
import { CohostDesk, CohostOffer, InviteButton } from "./cohost-panel";
import { LiveDesk } from "./live-desk";
import { LiveStatus } from "./on-air-bar";
import { endingSoon, SlotLine } from "./slot-line";
import { MicControl, MIC_REFUSED, LiveAlert, isOpen } from "./on-air-controls";
import { ShortcutsButton } from "./shortcuts-section";

const MODE = "voice_over_autodj";

const PROBLEM = {
  other_dj: "Another DJ is live. Ask them to finish, or ask an admin.",
  live_elsewhere: "You are already live in another tab or on another device.",
  failed: "Could not go live. Try again.",
  lost: "Your broadcast ended. Back on Auto-DJ.",
  rejoining: "Could not reach your broadcast. Trying again.",
  unscheduled: "You can only go live during your own show.",
  time_up: "Your show time is over. Back on Auto-DJ.",
} as const;

function OffAir({ show, isAdmin, curator, slot, schedule }: { show: Extract<StudioState, { phase: "off" }>; isAdmin: boolean; curator: boolean; slot: Slot | null; schedule: ReactNode }) {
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
    <div className="overview-columns w-full min-w-0 px-3 py-6 tablet:px-6">
      {mic === "refused" ? <Notice tone="error" className="whole-row">{MIC_REFUSED}</Notice> : null}
      <div className="whole-row min-w-0 empty:hidden">
        {/* Said once: the line below says it when pressing Go live found out. */}
        <CohostOffer alreadySaid={show.problem === "live_elsewhere"} />
      </div>
      {show.problem === null ? null : <Notice className="whole-row" tone={show.problem === "lost" || show.problem === "time_up" ? "warn" : "error"}>{PROBLEM[show.problem]}</Notice>}
      <div className="flex min-w-0 flex-col gap-3 rounded-surface border border-line bg-surface p-5">
        <h2 className="text-title font-semibold break-anywhere">Ready when you are</h2>
        {noVoice ? (
          <Notice tone="warn">Live voice is not available. You can still run a show, but listeners hear music only.</Notice>
        ) : (
          <p className="break-anywhere text-fg-muted">Your microphone goes on air as soon as you press the button. Use headphones so the music does not echo into it. Until then, Auto-DJ plays.</p>
        )}
        {slot === null ? null : <SlotLine slot={slot} canSchedule={curator} />}
        <div className="flex flex-wrap items-center gap-3">
          <ConfirmDialog
            trigger={
              <Button variant="primary" size="primary" disabled={slot?.open === false} focusableWhenDisabled>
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

/**
 * The desk takes the whole window: the station's menu is put away (live.css) and the page bar becomes the desk's own
 * strip. "Show menu" brings the menu back without touching the decks.
 */
function useFullWindow(live: boolean) {
  const { on } = useStudioDesk();
  const [menu, setMenu] = useState(false);
  const desk = live && on;
  const toggle = desk ? (
    <Button variant="quiet" className="shrink-0" onClick={() => setMenu(!menu)}>
      {menu ? "Full window" : "Show menu"}
    </Button>
  ) : null;
  return { toggle, marks: desk ? { "data-desk": true, "data-full-desk": true, ...(menu ? {} : { "data-no-menu": true }) } : {} };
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

/** The Studio's Live page: going live, running the show and ending it. */
/**
 * What a DJ handles during a show besides the desk: `onAir` belongs with who is on air, `panels` under the music. Both
 * are above the schedule while off air.
 */
export function LiveScreen({ isAdmin, curator = isAdmin, name, onAir, panels, schedule }: { isAdmin: boolean; /** May change the Library, so an empty pad board can send them there. */ curator?: boolean; name: string; onAir?: ReactNode; panels?: ReactNode; schedule?: ReactNode }) {
  const show = useStudioShow();
  const slot = useSlot(CHANNEL_ID);
  const cohosting = useCohost().phase === "in" && show.phase === "off";
  const full = useFullWindow(show.phase === "live");
  return (
    <div {...full.marks} className={show.phase === "live" ? "flex min-w-0 flex-1 flex-col tablet:h-under-onair tablet:flex-none" : "flex min-w-0 flex-1 flex-col"}>
      <TopBar
        title="Live"
        pinned={show.phase === "live"}
        tools={
          show.phase === "live" ? (
            <>
              <LiveStatus show={show} />
              <ModeSwitch />
              <ShortcutsButton />
              <InviteButton />
            </>
          ) : (
            <span className="max-w-full min-w-0 rounded-pill bg-surface-muted px-3 py-1 text-caption font-semibold break-anywhere text-fg-muted">{show.phase === "starting" ? "Getting ready" : cohosting ? "CO-HOSTING" : "OFF AIR"}</span>
          )
        }
        {...(show.phase === "live" ? { beside: (
            <>
              {full.toggle}
              <MicControl />
            </>
          ), end: <LiveActions show={show} />, apart: true } : {})}
      />
      {show.phase === "live" ? (
        <>
          <LiveAlert commandFailed={show.commandFailed} endsSoon={endingSoon(slot, Date.now())} />
          <LiveDesk
            curator={curator}
            onAir={onAir}
            panels={panels}
          />
        </>
      ) : cohosting ? (
        <CohostDesk name={name} />
      ) : show.phase === "off" ? (
        <OffAir
          show={show}
          isAdmin={isAdmin}
          curator={curator}
          slot={slot}
          schedule={
            <>
              {onAir}
              {panels}
              {schedule}
            </>
          }
        />
      ) : null}
    </div>
  );
}
