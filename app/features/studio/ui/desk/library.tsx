import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import { Button } from "../../../../shared/ui/button";
import { Cover } from "../../../../shared/ui/media";
import type { FoundTrack } from "../../model/queueApi";
import { clockText } from "../../model/show";
import { TRACK_DRAG } from "./deck";

type Props = { tracks: readonly FoundTrack[]; /** Decks that are playing: nothing is loaded over them. */ busy: Readonly<Record<StudioDeckId, boolean>>; load: (deck: StudioDeckId, track: FoundTrack) => void };

const nameOf = (track: FoundTrack): string => (track.artist === "" ? track.title : `${track.artist}, ${track.title}`);

/** The Library under the decks, as a table: drag a row onto a deck, or press A or B. */
export function LibraryTable({ tracks, busy, load }: Props) {
  return (
    <div className="desk-tracks min-w-0">
      <table aria-label="Library tracks" className="w-full table-fixed border-collapse text-left">
        <thead className="text-caption text-fg-muted">
          <tr className="border-b border-line">
            <th scope="col" className="py-1 pr-2 font-semibold">Title</th>
            <th scope="col" className="desk-wide w-1/4 py-1 pr-2 font-semibold">Artist</th>
            <th scope="col" className="desk-medium w-14 py-1 pr-2 text-right font-semibold">BPM</th>
            <th scope="col" className="desk-medium w-14 py-1 pr-2 text-right font-semibold">Time</th>
            <th scope="col" className="w-24 py-1 text-right font-semibold">Load</th>
          </tr>
        </thead>
        <tbody>
          {tracks.map((track) => (
            <tr
              key={track.id}
              draggable={track.url !== null}
              onDragStart={(event) => event.dataTransfer.setData(TRACK_DRAG, track.id)}
              className="border-b border-line odd:bg-surface-muted hover:bg-control-hover"
            >
              <td className="py-1 pr-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="desk-cover">
                    <Cover url={track.coverUrl} />
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-1 font-medium break-anywhere" title={track.title}>{track.title}</span>
                    <span className="line-clamp-1 text-caption break-anywhere text-fg-muted desk-narrow">{track.artist}</span>
                  </span>
                </span>
              </td>
              <td className="desk-wide py-1 pr-2">
                <span className="line-clamp-1 break-anywhere text-fg-muted">{track.artist}</span>
              </td>
              <td className="desk-medium py-1 pr-2 text-right tabular-nums">{track.bpm === null ? "–" : track.bpm.toFixed(0)}</td>
              <td className="desk-medium py-1 pr-2 text-right tabular-nums">{track.durationMs === null ? "–" : clockText(track.durationMs)}</td>
              <td className="py-1">
                <span className="flex justify-end gap-1">
                  {(["A", "B"] as const).map((deck) => (
                    <Button key={deck} className="min-w-0" aria-label={`Load on deck ${deck}: ${nameOf(track)}`} disabled={track.url === null || busy[deck]} title={busy[deck] ? `Pause deck ${deck} to load it` : undefined} onClick={() => load(deck, track)}>
                      {deck}
                    </Button>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
