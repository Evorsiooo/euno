import { dateText } from "../../../shared/ui/time";
import { Button } from "../../../shared/ui/button";
import { Cover } from "../../../shared/ui/media";
import { cx } from "../../../shared/ui/cx";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { isRowClick, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { Checkbox } from "../../../shared/ui/toggle";
import { lengthText } from "../model/cues";
import type { TrackRow } from "../model/libraryApi";
import type { LibraryListState } from "../model/useLibrary";

/** The Library's table with its loading, empty and error states. */
const addedText = (ms: number): string => (ms === 0 ? "" : dateText(ms));

type RowsProps = { tracks: readonly TrackRow[]; selected: ReadonlySet<string>; onToggle: (id: string) => void; onToggleAll: () => void; onEdit: (track: TrackRow) => void; openId: string | null };

function Rows({ tracks, selected, onToggle, onToggleAll, onEdit, openId }: RowsProps) {
  const all = tracks.length > 0 && tracks.every((t) => selected.has(t.id));
  const some = !all && tracks.some((t) => selected.has(t.id));
  // With a track open the pane needs the room, so album and date give it up.
  const wideOnly = openId === null ? "desktop:table-cell" : "";
  return (
    <div className="@container min-w-0">
    <Table label="Tracks" columns="fixed">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell className="w-12">
            <Checkbox label="" aria-label="Select all shown tracks" checked={all} indeterminate={some} onCheckedChange={onToggleAll} />
          </TableHeaderCell>
          <TableHeaderCell>Title</TableHeaderCell>
          <TableHeaderCell className="hidden w-1/6 wide:table-cell">Artist</TableHeaderCell>
          <TableHeaderCell className={cx("hidden w-1/8", wideOnly)}>Album</TableHeaderCell>
          <TableHeaderCell className={cx("hidden w-1/8", wideOnly)}>Playlists</TableHeaderCell>
          <TableHeaderCell numeric className="w-16 @max-cramped:hidden tablet:w-22">Length</TableHeaderCell>
          <TableHeaderCell className="hidden w-20 wide:table-cell">Jingle</TableHeaderCell>
          <TableHeaderCell className={cx("hidden w-30", wideOnly)}>Added</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {tracks.map((track) => (
          <TableRow key={track.id} selected={selected.has(track.id) || track.id === openId} className="cursor-pointer" onClick={(e) => isRowClick(e.target) && onEdit(track)}>
            <TableCell>
              <Checkbox label="" aria-label={`Select ${track.title}`} checked={selected.has(track.id)} onCheckedChange={() => onToggle(track.id)} />
            </TableCell>
            <TableCell>
              <button type="button" data-edit={track.id} onClick={() => onEdit(track)} className="flex min-h-touch w-full min-w-0 items-center gap-3 text-left">
                <span className="flex @max-cramped:hidden">
                  <Cover url={track.coverUrl} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                <span className="sr-only">Edit </span>
                <span className="w-full truncate font-semibold @max-cramped:break-anywhere @max-cramped:whitespace-normal">{track.title}</span>
                {/* Below the wide width the artist and the jingle mark move under the title, where their columns are hidden. */}
                {track.artist === "" && !track.isJingle && track.blocked !== true ? null : (
                  <span className="w-full truncate text-caption text-fg-muted @max-cramped:break-anywhere @max-cramped:whitespace-normal wide:hidden">{[track.artist, track.isJingle ? "Jingle" : "", track.blocked === true ? "Off the air" : ""].filter(Boolean).join(" · ")}</span>
                )}
                <span className="hidden text-caption text-fg-muted tabular-nums @max-cramped:block">{lengthText(track.durationMs)}</span>
                </span>
              </button>
            </TableCell>
            <TableCell truncate className="hidden wide:table-cell">{track.artist}</TableCell>
            <TableCell truncate className={cx("hidden text-fg-muted", wideOnly)}>{track.album}</TableCell>
            <TableCell truncate className={cx("hidden text-fg-muted", wideOnly)}>{track.playlists.join(", ")}</TableCell>
            <TableCell numeric className="whitespace-nowrap text-fg-muted @max-cramped:hidden">{lengthText(track.durationMs)}</TableCell>
            <TableCell className="hidden wide:table-cell">
              {track.isJingle ? <span className="rounded-pill bg-synced-soft px-2 py-0.5 text-caption font-semibold text-synced">Jingle</span> : null}
              {track.blocked === true ? <span className="rounded-pill bg-warn-soft px-2 py-0.5 text-caption font-semibold whitespace-nowrap text-warn">Off air</span> : null}
            </TableCell>
            <TableCell className={cx("hidden whitespace-nowrap text-fg-muted", wideOnly)}>{addedText(track.createdAtUtcMs)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
    </div>
  );
}

type BodyProps = RowsProps & { state: LibraryListState; filtered: boolean; reload: () => void; more: () => void; onClear: () => void };

export function TrackList({ state, filtered, reload, more, onClear, ...rows }: BodyProps) {
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading tracks" className="flex flex-col gap-2 p-3">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState className="m-3" title="Could not load tracks" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (state.tracks.length === 0) {
    return filtered ? (
      <EmptyState className="m-3" title="No tracks match." action={<Button variant="secondary" onClick={onClear}>Clear filters</Button>}>
        Try another search or filter.
      </EmptyState>
    ) : (
      <EmptyState className="m-3" title="Your library is empty.">Add tracks to start the station.</EmptyState>
    );
  }
  return (
    <div className="flex min-w-0 flex-col">
      {state.stale ? (
        <ErrorState title="Could not refresh the list" action={<Button onClick={reload}>Try again</Button>}>
          The tracks shown may be out of date.
        </ErrorState>
      ) : null}
      <Rows {...rows} tracks={state.tracks} />
      {state.moreFailed ? <ErrorState title="Could not load more">Try again in a moment.</ErrorState> : null}
      {state.next === null ? null : (
        <Button variant="secondary" onClick={more} disabled={state.loadingMore} focusableWhenDisabled className="m-3 self-start">
          {state.loadingMore ? "Loading" : "Show more"}
        </Button>
      )}
    </div>
  );
}

