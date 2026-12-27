import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Icon } from "../../../shared/ui/icons";
import { Avatar, Box } from "../../../shared/ui/media";
import { Notice } from "../../../shared/ui/notice";
import { Panel } from "../../../shared/ui/workspace";
import { cohost, useCohost, useCohostList, useCohostVoice, useLiveShowOwner, useShowIsLive } from "../model/cohostShow";
import type { CohostProblem } from "../model/cohost";

const PROBLEM: Record<CohostProblem, string> = {
  mic: "Microphone access is off. Allow it in your browser, then try again.",
  gone: "You are no longer in the show.",
  refused: "You cannot join this show.",
};

/** Off air while another DJ is live: the offer to join them. */
export function CohostOffer() {
  const live = useShowIsLive();
  const { phase, problem } = useCohost();
  const owner = useLiveShowOwner(live);
  if (!live && problem === null) return null;
  return (
    <>
      {problem === null ? null : <Notice tone={problem === "gone" ? "warn" : "error"}>{PROBLEM[problem]}</Notice>}
      {live && owner === "mine" && phase === "out" ? <Notice tone="warn">You are already live in another tab or on another device.</Notice> : null}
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
    <div className="mx-auto flex w-full max-w-180 min-w-0 flex-col gap-3 px-3 py-6 tablet:px-6">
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
