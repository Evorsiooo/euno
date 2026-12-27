import { useRef } from "react";
import { gainDbToLinear } from "../../../../../core/automix/loudness";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import { studioDesk, useStudioDesk } from "../../model/show";
import { useFrames } from "../../model/useFrames";

const SEGMENTS = 14;
/** The quietest level the meter shows, in dB below full. */
const FLOOR_DB = -36;

/** A deck's level as it goes into the crossfader: the file, its EQ and its fader. Green, then amber, then red at the top. */
export function Meter({ id }: { id: StudioDeckId }) {
  const view = useStudioDesk();
  const deck = view.state.decks[id];
  const track = deck.trackId === null ? undefined : view.tracks[deck.trackId];
  const column = useRef<HTMLSpanElement>(null);

  useFrames(() => {
    const level = studioDesk.level(id) * gainDbToLinear(deck.gainDb + (track?.gainDb ?? 0));
    const share = level <= 0 ? 0 : Math.max(0, 1 - (20 * Math.log10(level)) / FLOOR_DB);
    const lit = Math.round(Math.min(1, share) * SEGMENTS);
    column.current?.childNodes.forEach((node, index) => (node as HTMLElement).toggleAttribute("data-lit", index < lit));
  }, deck.playing && track !== undefined && view.positions[id] < track.durationMs);

  return (
    <span ref={column} aria-hidden="true" className="flex h-40 w-2 flex-col-reverse gap-px">
      {Array.from({ length: SEGMENTS }, (_, index) => (
        <span key={index} className={index >= SEGMENTS - 2 ? "flex-1 rounded-pill bg-on-air opacity-20 data-lit:opacity-100" : index >= SEGMENTS - 5 ? "flex-1 rounded-pill bg-warn opacity-20 data-lit:opacity-100" : "flex-1 rounded-pill bg-accent opacity-20 data-lit:opacity-100"} />
      ))}
    </span>
  );
}
