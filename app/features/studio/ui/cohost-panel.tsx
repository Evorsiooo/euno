import { useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog, Dialog } from "../../../shared/ui/dialog";
import { Icon } from "../../../shared/ui/icons";
import { Avatar, Box } from "../../../shared/ui/media";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { Panel } from "../../../shared/ui/workspace";
import { cohost, inviteCohost, useCohost, useCohostList, useCohostVoice, useLiveShowOwner, useShowIsLive } from "../model/cohostShow";
import type { CohostProblem } from "../model/cohost";

const PROBLEM: Record<CohostProblem, string> = {
  mic: "Microphone access is off. Allow it in your browser, then try again.",
  gone: "You are no longer in the show.",
  refused: "You cannot join this show. Its DJ can invite you, if there is room.",
};

/** The show on air is this person's own, run from somewhere else. */
function LiveElsewhere({ here, mine, alreadySaid }: { here: boolean; mine: boolean; alreadySaid: boolean }) {
  if (here || !mine || alreadySaid) return null;
  return <Notice tone="warn">You are already live in another tab or on another device.</Notice>;
}

/** Off air while another DJ is live: the offer to join them. */
export function CohostOffer({ alreadySaid = false }: { /** The page already says this person is live elsewhere. */ alreadySaid?: boolean }) {
  const live = useShowIsLive();
  const { phase, problem } = useCohost();
  const owner = useLiveShowOwner(live);
  if (!live && problem === null) return null;
  return (
    <>
      {problem === null ? null : <Notice tone={problem === "gone" ? "warn" : "error"}>{PROBLEM[problem]}</Notice>}
      <LiveElsewhere here={phase !== "out"} mine={live && owner === "mine"} alreadySaid={alreadySaid} />
      {live && (owner === "other" || phase !== "out") ? (
        <Box className="flex-wrap">
          <p className="min-w-0 flex-1 basis-40 break-anywhere">A DJ is live. You can talk with them in their show.</p>
          <Button disabled={phase !== "out"} onClick={() => void cohost.join()}>
            {phase === "joining" ? "Joining" : "Join as co-host"}
          </Button>
        </Box>
      ) : null}
    </>
  );
}

function voiceWords(muted: boolean, status: string): string {
  if (muted) return "muted";
  if (status === "live") return "mic live";
  if (status === "unavailable") return "voice not available, trying again";
  return status === "reconnecting" ? "reconnecting voice" : "connecting voice";
}

/** The co-host's own desk while they are in the show. */
export function CohostDesk({ name }: { name: string }) {
  const { muted } = useCohost();
  const voice = useCohostVoice();
  return (
    <div className="flex w-full max-w-180 min-w-0 flex-col gap-3 px-3 py-6 tablet:px-6">
      {voice.listenersPaused ? <Notice tone="warn">Live voice is paused. Listeners hear music.</Notice> : null}
      <Box className="flex-wrap">
        <Avatar name={name} />
        <div className="flex min-w-0 flex-1 basis-24 flex-col">
          <span className="font-semibold break-anywhere">{name}</span>
          <span role="status" className="text-caption text-fg-muted">Co-host · {voiceWords(muted, voice.status)}</span>
        </div>
        <Button variant={muted ? "strong" : "secondary"} onClick={() => cohost.toggleMute()}>
          <Icon name={muted ? "mic-off" : "mic"} />
          {muted ? "Unmute" : "Mute"}
        </Button>
        <Button variant="end" onClick={() => cohost.leave()}>
          Leave show
        </Button>
      </Box>
      <p className="break-anywhere text-caption text-fg-muted">Use headphones so the others do not echo into your microphone.</p>
    </div>
  );
}

const INVITE_WORDS = { invited: "Invited. They can join from their Live page.", unknown: "No DJ has that username.", failed: "That did not work. Try again." } as const;

/** The form asking in a DJ who is not on this show. */
function Invite() {
  const [username, setUsername] = useState("");
  const [answer, setAnswer] = useState<keyof typeof INVITE_WORDS | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (username.trim() === "") return;
    setAnswer(await inviteCohost(username.trim()));
  };
  return (
    <form aria-label="Invite a co-host" onSubmit={(event) => void submit(event)} className="flex min-w-0 flex-col gap-3">
      <TextField label="Their username" name="cohost-username" autoComplete="off" value={username} onChange={(e) => (setAnswer(null), setUsername(e.target.value))} />
      {answer === null ? null : <p role="status" className="break-anywhere text-fg-muted">{INVITE_WORDS[answer]}</p>}
      <Button type="submit" className="self-start">
        Invite
      </Button>
    </form>
  );
}

/** In the page bar while live: the show's DJ asks somebody in. */
export function InviteButton() {
  return (
    <Dialog trigger={<Button variant="quiet" className="shrink-0">Invite</Button>} title="Invite a co-host" description="DJs on this show can join without asking. Anyone else needs an invitation." closeLabel="Close">
      <Invite />
    </Dialog>
  );
}

/** Beside the live desk: who else is in the show. Nobody else, nothing. */
export function CohostList() {
  const { list, refused, remove } = useCohostList();
  if (list.length === 0) return null;
  return (
    <Panel title="Co-hosts">
      {refused ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      <ul aria-label="Co-hosts" className="flex min-w-0 flex-col gap-2">
        {list.map(({ userId, name }) => (
          <li key={userId}>
            <Box>
              <Avatar name={name} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold break-anywhere">{name}</span>
                <span className="text-caption text-fg-muted">Co-host</span>
              </div>
              <ConfirmDialog
                trigger={<Button variant="secondary">Remove</Button>}
                title={`Remove ${name}?`}
                description="They leave your show and cannot rejoin it."
                confirmLabel="Remove"
                cancelLabel="Cancel"
                onConfirm={() => remove(userId)}
              />
            </Box>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
