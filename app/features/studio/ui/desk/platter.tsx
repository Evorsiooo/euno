import { useRef, useState, type PointerEvent } from "react";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import { studioDesk, useStudioDesk } from "../../model/show";
import { still, useFrames } from "../../model/useFrames";
import { deckNow } from "./waveform";

/** One turn of a record at 33⅓ turns a minute, in ms of music. */
const MS_PER_TURN = 1_800;

type Drag = { angle: number; /** How far the hand has turned the record, in turns. */ turned: number; positionMs: number };

/** Less turning than this is a tap or a resting hand: nothing moves. */
const LEAST_TURN = 0.02;

/** The pointer's angle round the middle of the record, in turns. */
function angleOf(event: PointerEvent<HTMLElement>): number {
  const box = event.currentTarget.getBoundingClientRect();
  return Math.atan2(event.clientY - box.top - box.height / 2, event.clientX - box.left - box.width / 2) / (2 * Math.PI);
}

/**
 * The disc of a deck: it turns as the deck plays, with the song's cover on it. Turning it by hand finds a place; the
 * deck moves there when let go, so listeners hear one clean jump and not the searching. The position bar above does the
 * same from the keyboard, so this is left out of the keyboard and screen reader order.
 */
export function Platter({ id }: { id: StudioDeckId }) {
  const view = useStudioDesk();
  const deck = view.state.decks[id];
  const track = deck.trackId === null ? undefined : view.tracks[deck.trackId];
  const disc = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [held, setHeld] = useState<number | null>(null);

  useFrames(() => {
    // With less movement asked for, the record stands still; the bar above shows where the track is.
    const turns = still() ? 0 : (drag.current?.positionMs ?? deckNow(id)) / MS_PER_TURN;
    if (disc.current !== null) disc.current.style.transform = `rotate(${(turns % 1) * 360}deg)`;
  }, deck.playing && held === null && track !== undefined && view.positions[id] < track.durationMs);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (track === undefined || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { angle: angleOf(event), turned: 0, positionMs: deckNow(id) };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (from === null || track === undefined) return;
    const angle = angleOf(event);
    // The shortest way round, so passing the back of the circle does not count as a whole turn the other way.
    const turned = ((((angle - from.angle) % 1) + 1.5) % 1) - 0.5;
    drag.current = { angle, turned: from.turned + turned, positionMs: Math.min(track.durationMs, Math.max(0, from.positionMs + turned * MS_PER_TURN)) };
    if (Math.abs(drag.current.turned) >= LEAST_TURN) setHeld(drag.current.turned * MS_PER_TURN);
  };
  const release = (keep: boolean) => () => {
    const end = drag.current;
    drag.current = null;
    setHeld(null);
    // Only the distance turned counts: a playing record has moved on while it was held.
    if (keep && end !== null && Math.abs(end.turned) >= LEAST_TURN) studioDesk.jump(id, deckNow(id) + end.turned * MS_PER_TURN);
  };

  return (
    <div
      aria-hidden="true"
      data-platter={track === undefined ? "empty" : "loaded"}
      title={track === undefined ? undefined : "Turn to find a place"}
      className="desk-platter"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={release(true)}
      onPointerCancel={release(false)}
      onLostPointerCapture={release(false)}
    >
      <div ref={disc} className="desk-disc">
        {/* The song's cover is the whole face of the disc; without one it is a plain record. */}
        {track?.coverUrl ? <img src={track.coverUrl} alt="" draggable={false} className="desk-art object-cover" /> : <span className="desk-label bg-surface-muted" />}
        <span className="desk-marker" />
      </div>
      <span className="desk-spindle" />
      {held === null ? null : <span className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-control bg-surface px-2 text-caption font-semibold tabular-nums">{`${held < 0 ? "−" : "+"}${(Math.abs(held) / 1_000).toFixed(1)} s`}</span>}
    </div>
  );
}
