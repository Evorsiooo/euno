import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import { ErrorState } from "../../../shared/ui/states";
import type { Queue, QueueTrack } from "../model/queueApi";
import { clockText, useNow } from "../model/show";
import { useQueue, type QueueState } from "../model/useQueue";
import { AddTrack } from "./add-track";

const nameOf = (track: QueueTrack): string => (track.artist === "" ? track.title : `${track.artist}, ${track.title}`);

/** Time left, and what the DJ can talk over: the intro still to go, or how far away the outro is. */
function timing(track: QueueTrack, nowMs: number): string {
  const into = nowMs - track.startUtcMs;
  const left = `${clockText(track.durationMs - into)} left`;
  if (track.introEndsInMs !== null && into < track.introEndsInMs) return `${left}. Intro ends in ${clockText(track.introEndsInMs - into)}.`;
  if (track.outroStartsInMs === null) return left;
  return into < track.outroStartsInMs ? `${left}. Outro in ${clockText(track.outroStartsInMs - into)}.` : `${left}. Outro.`;
}

type NowPlayingProps = { track: QueueTrack; queue: Queue; busy: boolean; change: QueueState["change"] };

function NowPlaying({ track, queue, busy, change }: NowPlayingProps) {
  const ticking = useNow(true) + queue.offsetMs;
  const paused = queue.pausedAtMs !== null || queue.pausing;
  const now = queue.pausedAtMs ?? ticking;
  const run = (type: string) => () => void change({ type, payload: {} });
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
      <div className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="text-caption font-semibold text-fg-muted">{queue.pausing ? "Pausing in a few seconds" : paused ? "Music paused" : "Now playing"}</span>
        <span className="font-semibold break-anywhere">{nameOf(track)}</span>
        <span className="text-fg-muted tabular-nums">{timing(track, now)}</span>
      </div>
      <span className="flex flex-wrap gap-2">
        <Button disabled={busy} focusableWhenDisabled onClick={run(paused ? "autodj.resume" : "autodj.pause")}>
          {paused ? "Resume music" : "Pause music"}
        </Button>
        <Button disabled={busy || paused} focusableWhenDisabled onClick={run("autodj.skip")}>
          Skip
        </Button>
      </span>
    </div>
  );
}

function Upcoming({ tracks, busy, change }: { tracks: readonly QueueTrack[]; busy: boolean; change: QueueState["change"] }) {
  // Dragging is a shortcut; the buttons do the same without a pointer.
  const [dragged, setDragged] = useState<string | null>(null);
  const drop = (ontoItemId: string) => {
    if (dragged !== null && dragged !== ontoItemId) void change({ type: "autodj.move", payload: { itemId: dragged, ontoItemId } });
    setDragged(null);
  };
  return (
    <ol aria-label="Up next" className="flex min-w-0 flex-col">
      {tracks.map((track, index) => {
        const name = nameOf(track);
        const first = index === 0 || tracks[index - 1]?.changeable !== true;
        const act = (type: string, payload: Record<string, unknown>) => () => void change({ type, payload });
        return (
          <li
            key={track.itemId}
            draggable={track.changeable && !busy}
            onDragStart={(event) => {
              // Firefox does not start a drag without data.
              event.dataTransfer.setData("text/plain", name);
              setDragged(track.itemId);
            }}
            onDragOver={(event) => {
              if (dragged !== null && track.changeable) event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              drop(track.itemId);
            }}
            onDragEnd={() => setDragged(null)}
            className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-line py-2 last:border-b-0">
            <span className="min-w-0 flex-1 basis-48 break-anywhere">{name}</span>
            {track.changeable ? (
              <span className="flex flex-wrap gap-1">
                <Button variant="quiet" focusableWhenDisabled aria-label={`Play next: ${name}`} disabled={busy || first} onClick={act("autodj.move", { itemId: track.itemId, direction: "top" })}>
                  Play next
                </Button>
                <Button variant="quiet" focusableWhenDisabled aria-label={`Move up: ${name}`} disabled={busy || first} onClick={act("autodj.move", { itemId: track.itemId, direction: "up" })}>
                  Up
                </Button>
                <Button variant="quiet" focusableWhenDisabled aria-label={`Move down: ${name}`} disabled={busy || index === tracks.length - 1} onClick={act("autodj.move", { itemId: track.itemId, direction: "down" })}>
                  Down
                </Button>
                <Button variant="quiet" focusableWhenDisabled aria-label={`Remove: ${name}`} disabled={busy} onClick={act("autodj.remove", { itemId: track.itemId })}>
                  Remove
                </Button>
              </span>
            ) : (
              <span className="text-caption text-fg-muted">Starting now</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Body({ queue, busy, change }: { queue: Queue; busy: boolean; change: QueueState["change"] }) {
  const [current, ...next] = queue.items;
  return (
    <>
      {current === undefined ? null : <NowPlaying track={current} queue={queue} busy={busy} change={change} />}
      {next.length === 0 ? <p className="text-fg-muted">The queue is empty. Auto-DJ will choose the next track.</p> : <Upcoming tracks={next} busy={busy} change={change} />}
    </>
  );
}

/** The music of a live show: what is on, what comes next, and the DJ's changes to it. */
export function QueueSection() {
  const { queue, failed, busy, refused, retry, change } = useQueue();
  return (
    <Section title="Queue" description="Changes reach listeners a few seconds after you make them.">
      {failed ? (
        <ErrorState title="Could not load the queue" action={<Button onClick={retry}>Try again</Button>}>
          Your microphone still works.
        </ErrorState>
      ) : null}
      {refused ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      {queue === null ? (
        failed ? null : (
          <div role="status" aria-label="Loading the queue" className="flex flex-col gap-2">
            <Skeleton className="h-14" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        )
      ) : (
        <Body queue={queue} busy={busy} change={change} />
      )}
      <div>
        <AddTrack onAdd={(trackId, position) => change({ type: "autodj.queue", payload: { trackId, position } })} />
      </div>
    </Section>
  );
}
