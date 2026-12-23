import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, IconButton } from "../../../shared/ui/button";
import { Group, Row, Rows } from "../../../shared/ui/group";
import { Skeleton } from "../../../shared/ui/loading";
import { Cover } from "../../../shared/ui/media";
import { Slider } from "../../../shared/ui/slider";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { readReplay, type ReplayShow } from "../model/replayData";
import { listedSongs } from "../model/timeline";
import { replayPlayer, useReplayPlayer } from "../model/replayPlayer";
import { byLine, lengthText, titleOf } from "./words";

type Loaded = "loading" | "error" | "missing" | ReplayShow;

function useShow(id: string) {
  const [show, setShow] = useState<Loaded>("loading");
  const load = useCallback(() => {
    setShow("loading");
    void readReplay(id).then((read) => setShow(read ?? "error"));
  }, [id]);
  useEffect(load, [load]);
  return { show, reload: load };
}

type Controls = { show: ReplayShow; volume: number; onVolume: (percent: number) => void; onBackToLive: () => void };

/** Play, the place in the show, and volume. The place can be moved only when jumping is on. */
function Playing({ show, volume, onVolume, onBackToLive }: Controls) {
  const player = useReplayPlayer();
  const mine = player.show?.id === show.id;
  const playing = mine && player.playing;
  const positionMs = mine ? player.positionMs : 0;
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-surface border border-line bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <Button variant="primary" size="primary" onClick={() => (playing ? replayPlayer.pause() : replayPlayer.play(show))}>
          {playing ? "Pause" : "Play"}
        </Button>
        <span className="text-fg-muted tabular-nums">
          {lengthText(positionMs)} / {lengthText(show.durationMs)}
        </span>
        {mine ? (
          <span className="ml-auto">
            <Button onClick={onBackToLive}>Back to live</Button>
          </span>
        ) : null}
      </div>
      {show.allowJumping && show.durationMs > 0 ? (
        <Slider label="Position in the show" showLabel={false} value={Math.floor(positionMs / 1000)} min={0} max={Math.ceil(show.durationMs / 1000)} step={5} valueText={(seconds) => lengthText(seconds * 1000)} onValueChange={(seconds) => (mine ? replayPlayer.seek(seconds * 1000) : replayPlayer.play(show, seconds * 1000))} />
      ) : null}
      <Slider label="Volume" value={volume} min={0} max={100} step={5} onValueChange={onVolume} valueText={(percent) => `${percent} percent`} />
      {mine && player.failed ? <p role="alert">This replay could not be played. Try again later.</p> : null}
    </div>
  );
}

function Tracks({ show }: { show: ReplayShow }) {
  const songs = listedSongs(show);
  if (songs.length === 0) return null;
  return (
    <Group title="Tracks">
      {show.allowJumping ? null : <p className="text-caption text-fg-muted">Jumping is off for this replay.</p>}
      <Rows>
        {songs.map((track, index) => (
          <Row
            key={`${track.atMs}-${index}`}
            lead={<Cover url={track.coverUrl ?? null} />}
            title={track.title}
            detail={track.artist}
            end={lengthText(Math.max(0, track.atMs))}
            action={<IconButton label={`Play from ${track.title}`} icon="play" variant="quiet" disabled={!show.allowJumping} onClick={() => replayPlayer.play(show, Math.max(0, track.atMs))} />}
          />
        ))}
      </Rows>
    </Group>
  );
}

function Body({ show, reload, ...controls }: { show: Loaded; reload: () => void } & Omit<Controls, "show">) {
  if (show === "loading") {
    return (
      <div role="status" aria-label="Loading the replay" className="flex min-w-0 flex-col gap-2">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (show === "missing") return <ErrorState title="This replay is not available">It may have been removed.</ErrorState>;
  if (show === "error") {
    return (
      <ErrorState title="Could not load replays" action={<Button onClick={reload}>Try again</Button>}>
        Try again.
      </ErrorState>
    );
  }
  return (
    <>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="min-w-0 text-title font-semibold break-anywhere">{titleOf(show)}</h2>
        <p className="min-w-0 text-caption break-anywhere text-fg-muted">
          {byLine(show)} · {lengthText(show.durationMs)}
        </p>
        {show.description === "" ? null : <p className="min-w-0 break-anywhere whitespace-pre-line">{show.description}</p>}
      </div>
      <Playing show={show} {...controls} />
      <Tracks show={show} />
    </>
  );
}

/** One replay: what it is, the controls, and its tracks with a jump to each (ux-spec 3.4). */
export function ReplayShowPage({ id, onBack, below, ...controls }: { id: string; onBack: () => void; below?: ReactNode } & Omit<Controls, "show">) {
  const { show, reload } = useShow(id);
  return (
    <>
      <TopBar title="Replay" end={<Button onClick={onBack}>All replays</Button>} />
      <div className="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-4 p-4 tablet:p-6">
        <Body show={show} reload={reload} {...controls} />
        {typeof show === "string" ? null : below}
      </div>
    </>
  );
}
