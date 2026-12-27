import { Button, IconButton } from "../../../shared/ui/button";
import { Cover } from "../../../shared/ui/media";
import { replayPlayer, useReplayPlayer } from "../model/replayPlayer";
import { trackAt } from "../model/timeline";
import { titleOf } from "./words";

/** The Player bar while a replay is in the player. */
export function ReplayBar({ onBackToLive, onOpen }: { onBackToLive: () => void; onOpen: (path: string) => void }) {
  const { show, playing, positionMs, failed } = useReplayPlayer();
  if (show === null) return null;
  const track = trackAt(show, positionMs);
  const line = failed ? "This replay could not be played. Try again later." : track === null ? "Replay" : `${track.title} · Replay`;
  return (
    <section aria-label="Player" className="min-w-0 border-t-4 border-accent bg-surface px-4 py-2 pb-safe shadow-overlay">
      <div className="bar-row flex min-w-0 items-center gap-3">
        <a
          href={`/replays?show=${show.id}`}
          className="flex min-w-0 flex-1 items-center gap-3"
          // Moving without reloading keeps the replay playing.
          onClick={(event) => {
            event.preventDefault();
            onOpen(`/replays?show=${encodeURIComponent(show.id)}`);
          }}
        >
          {/* Not on a phone: beside "Back to live" it would leave no room for the show's name. */}
          <span className="hidden shrink-0 tablet:flex">
            <Cover url={track?.coverUrl ?? null} size="bar" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="min-w-0 truncate font-semibold">{titleOf(show)}</span>
            <span className="min-w-0 truncate text-caption text-fg-muted">{line}</span>
          </span>
        </a>
        <Button onClick={onBackToLive}>Back to live</Button>
        <IconButton label={playing ? "Pause" : "Play"} icon={playing ? "pause" : "play"} variant="primary" size="primary" className="!rounded-pill" onClick={() => (playing ? replayPlayer.pause() : replayPlayer.play(show))} />
      </div>
    </section>
  );
}
