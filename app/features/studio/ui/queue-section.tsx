import { useState } from "react";
import { Button, IconButton } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Box, Cover, SongText } from "../../../shared/ui/media";
import { Notice } from "../../../shared/ui/notice";
import { ErrorState } from "../../../shared/ui/states";
import { Panel } from "../../../shared/ui/workspace";
import type { Queue, QueueTrack } from "../model/queueApi";
import { clockText, useNow } from "../model/show";
import { keyHint, useShortcut } from "../model/shortcuts";
import type { QueueState } from "../model/useQueue";

const nameOf = (track: QueueTrack): string => (track.artist === "" ? track.title : `${track.artist}, ${track.title}`);

const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });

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
  const skip = () => void change({ type: "autodj.skip", payload: {} });
  const skipKey = useShortcut("skip", () => {
    if (!busy && !paused) skip();
  });
  return (
    <Box className="flex-wrap">
      <Cover url={track.coverUrl} size="large" paused={paused} />
      <div className="flex min-w-0 flex-1 basis-32 flex-col">
        <span className="text-caption text-fg-muted">{queue.pausing ? "Pausing in a few seconds" : paused ? "Music paused" : "Now playing"}</span>
        <span className="font-semibold break-anywhere">{track.title}</span>
        {track.artist === "" ? null : <span className="break-anywhere text-fg-muted">{track.artist}</span>}
        <span className="text-caption text-fg-muted tabular-nums">{timing(track, now)}</span>
      </div>
      <Button disabled={busy || paused} focusableWhenDisabled {...keyHint(skipKey)} onClick={skip}>
        Skip
      </Button>
    </Box>
  );
}

type UpcomingProps = { tracks: readonly QueueTrack[]; offsetMs: number; paused: boolean; busy: boolean; change: QueueState["change"] };

function Upcoming({ tracks, offsetMs, paused, busy, change }: UpcomingProps) {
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
        const starts = timeOfDay.format(track.startUtcMs - offsetMs);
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
            className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-control py-1.5 hover:bg-control-hover"
          >
            <Cover url={track.coverUrl} />
            <SongText row title={track.title} artist={track.artist} {...(track.changeable ? (paused ? {} : { meta: starts }) : { meta: "Starting now" })} />
            {track.changeable ? (
              <span className="flex gap-0.5">
                <IconButton icon="top" focusableWhenDisabled label={`Play next: ${name}`} title="Play next" disabled={busy || first} onClick={act("autodj.move", { itemId: track.itemId, direction: "top" })} />
                <IconButton icon="up" focusableWhenDisabled label={`Move up: ${name}`} title="Move up" disabled={busy || first} onClick={act("autodj.move", { itemId: track.itemId, direction: "up" })} />
                <IconButton icon="down" focusableWhenDisabled label={`Move down: ${name}`} title="Move down" disabled={busy || index === tracks.length - 1} onClick={act("autodj.move", { itemId: track.itemId, direction: "down" })} />
                <IconButton icon="trash" focusableWhenDisabled label={`Remove: ${name}`} title="Remove" disabled={busy} onClick={act("autodj.remove", { itemId: track.itemId })} />
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** The Library search is on the page already: "Add track" puts the cursor in it. */
function focusLibrarySearch(): void {
  document.querySelector<HTMLInputElement>('input[name="queue-track-search"]')?.focus();
}

function Body({ queue, busy, change }: { queue: Queue; busy: boolean; change: QueueState["change"] }) {
  const [current, ...next] = queue.items;
  return (
    <>
      {current === undefined ? null : <NowPlaying track={current} queue={queue} busy={busy} change={change} />}
      {next.length === 0 ? (
        <div className="flex min-w-0 flex-col items-start gap-2">
          <p className="text-fg-muted">The queue is empty. Auto-DJ will choose the next track.</p>
          <Button onClick={focusLibrarySearch}>Add track</Button>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-caption font-semibold text-fg-muted">Up next</p>
          <Upcoming tracks={next} offsetMs={queue.offsetMs} paused={queue.pausedAtMs !== null || queue.pausing} busy={busy} change={change} />
        </div>
      )}
    </>
  );
}

/** The music of a live show: what is on, what comes next, and the DJ's changes to it. */
export function QueueSection({ state }: { state: QueueState }) {
  const { queue, failed, busy, refused, retry, change } = state;
  const paused = queue !== null && (queue.pausedAtMs !== null || queue.pausing);
  return (
    <Panel
      title="Music"
      actions={
        <Button disabled={busy || queue === null || queue.items.length === 0} focusableWhenDisabled onClick={() => void change({ type: paused ? "autodj.resume" : "autodj.pause", payload: {} })}>
          {paused ? "Resume music" : "Pause music"}
        </Button>
      }
    >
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
      <p className="text-caption text-fg-muted">Changes reach listeners a few seconds after you make them.</p>
    </Panel>
  );
}
