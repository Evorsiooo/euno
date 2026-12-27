import { useState } from "react";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import { Button } from "../../../../shared/ui/button";
import { cx } from "../../../../shared/ui/cx";
import { Icon } from "../../../../shared/ui/icons";
import type { DeskTrack } from "../../../../entities/desk/deskMix";
import { HOT_CUES } from "../../model/desk";
import { clockText, studioDesk, useStudioDesk } from "../../model/show";
import { Overview } from "./overview";
import { Platter } from "./platter";

/** Four places to jump back to. An empty one marks where the deck is. */
function HotCueRow({ id }: { id: StudioDeckId }) {
  const view = useStudioDesk();
  const { trackId } = view.state.decks[id];
  const marks = trackId === null ? undefined : view.hot[trackId];
  const [clearing, setClearing] = useState(false);
  const any = (marks ?? []).some((mark) => mark !== null);
  return (
    <div role="group" aria-label={`Hot cues, deck ${id}`} className="grid min-w-0 grid-cols-5 gap-1">
      {Array.from({ length: HOT_CUES }, (_, slot) => {
        const at = marks?.[slot] ?? null;
        const what = at === null ? `Set hot cue ${slot + 1}` : clearing ? `Clear hot cue ${slot + 1}` : `Jump to hot cue ${slot + 1}, at ${clockText(at)}`;
        return (
          <Button
            key={slot}
            className="min-w-0 px-0"
            variant={at === null ? "secondary" : clearing ? "end" : "strong"}
            aria-label={`${what}, deck ${id}`}
            title={at === null ? "Mark this place" : clockText(at)}
            disabled={trackId === null}
            onClick={() => {
              if (clearing && at !== null) studioDesk.clearHotCue(id, slot);
              else studioDesk.hotCue(id, slot);
              setClearing(false);
            }}
          >
            {clearing && at !== null ? `✕ ${slot + 1}` : slot + 1}
          </Button>
        );
      })}
      <Button className="min-w-0 px-0" aria-label={`Clear a hot cue, deck ${id}`} aria-pressed={clearing && any} variant={clearing && any ? "strong" : "secondary"} disabled={!any} title="Then press the hot cue to remove" onClick={() => setClearing(!clearing)}>
        <Icon name="trash" />
      </Button>
    </div>
  );
}

function Transport({ id, playing, empty }: { id: StudioDeckId; playing: boolean; empty: boolean }) {
  return (
    <div className="desk-transport grid min-w-0 grid-cols-3 gap-1">
      <Button className="min-w-0 px-1 whitespace-nowrap" aria-label={`Set cue, deck ${id}`} disabled={empty} onClick={() => studioDesk.setCue(id)}>
        Set cue
      </Button>
      <Button className="min-w-0 px-1 whitespace-nowrap" aria-label={`Back to cue, deck ${id}`} disabled={empty} onClick={() => studioDesk.toCue(id)}>
        Cue
      </Button>
      <Button variant="primary" className="min-w-0 px-1 whitespace-nowrap" aria-label={`${playing ? "Pause" : "Play"} deck ${id}`} disabled={empty} onClick={() => studioDesk.toggle(id)}>
        <Icon name={playing ? "pause" : "play"} />
        {playing ? "Pause" : "Play"}
      </Button>
    </div>
  );
}

/** The deck's letter, what is on it, how far it is and its tempo. */
function Title({ id, track, position }: { id: StudioDeckId; track: DeskTrack | undefined; position: number }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <h2 className="flex size-8 shrink-0 items-center justify-center rounded-control bg-surface-muted text-body font-semibold">
        <span className="sr-only">Deck </span>
        {id}
      </h2>
      {track === undefined ? (
        <p className="min-w-0 flex-1 text-fg-muted">Load a track</p>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="line-clamp-1 min-w-0 font-semibold break-anywhere" title={track.title}>{track.title}</p>
            <p className="line-clamp-1 min-w-0 text-caption break-anywhere text-fg-muted">{track.artist}</p>
          </div>
          <p className="shrink-0 text-right text-caption text-fg-muted tabular-nums">
            <span className="block">{clockText(position)} played</span>
            <span className="block">{clockText(Math.max(0, track.durationMs - position))} left</span>
          </p>
          {track.bpm ? (
            <p className="shrink-0 text-right text-title font-semibold tabular-nums">
              {track.bpm.toFixed(1)}
              <span className="block text-caption font-normal text-fg-muted">BPM</span>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** One deck: what is on it, its whole track, and its record beside its buttons. A track from the Library can be dropped on it. */
export function Deck({ id, onDrop }: { id: StudioDeckId; onDrop: (deck: StudioDeckId, trackId: string) => void }) {
  const view = useStudioDesk();
  const deck = view.state.decks[id];
  const track = deck.trackId === null ? undefined : view.tracks[deck.trackId];
  const position = view.positions[id];
  const playing = track !== undefined && deck.playing && position < track.durationMs;
  const [over, setOver] = useState(false);
  return (
    <section
      aria-label={`Deck ${id}`}
      className={cx(id === "A" ? "desk-a" : "desk-b", "flex min-w-0 flex-col justify-between gap-2 bg-surface p-2", over && "outline-2 -outline-offset-2 outline-accent")}
      onDragOver={(event) => {
        // A playing deck does not take a drop, and does not light up as if it would.
        if (!event.dataTransfer.types.includes(TRACK_DRAG) || playing) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onDrop(id, event.dataTransfer.getData(TRACK_DRAG));
      }}
    >
      <Title id={id} track={track} position={position} />
      {track === undefined ? <div className="h-touch rounded-control bg-canvas" /> : <Overview id={id} track={track} position={position} />}
      <div className="desk-body">
        <Platter id={id} />
        <div className="flex min-w-0 flex-col gap-1">
          <HotCueRow key={deck.trackId ?? ""} id={id} />
          <Transport id={id} playing={playing} empty={track === undefined} />
        </div>
      </div>
    </section>
  );
}

/** What a dragged Library row carries. */
export const TRACK_DRAG = "application/x-euno-track";
