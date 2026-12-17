import { useEffect, useRef, useState, type FormEvent, type MutableRefObject, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { Tabs } from "../../../shared/ui/tabs";
import { Checkbox } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { lengthText } from "../model/cues";
import type { JingleFilter, TrackRow } from "../model/libraryApi";
import { deleteMessage } from "../model/messages";
import { useLibraryAction, useTrackList, type LibraryListState } from "../model/useLibrary";
import { EditTrackDialog } from "./edit-track-dialog";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "yes", label: "Jingles" },
  { id: "no", label: "Not jingles" },
] as const;

type RowsProps = { tracks: readonly TrackRow[]; selected: ReadonlySet<string>; onToggle: (id: string) => void; onToggleAll: () => void; onEdit: (track: TrackRow) => void };

function Rows({ tracks, selected, onToggle, onToggleAll, onEdit }: RowsProps) {
  const all = tracks.length > 0 && tracks.every((t) => selected.has(t.id));
  return (
    <Table label="Tracks">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell className="w-12">
            <Checkbox label="" aria-label="Select all shown tracks" checked={all} onCheckedChange={onToggleAll} className="min-h-0" />
          </TableHeaderCell>
          <TableHeaderCell>Title</TableHeaderCell>
          <TableHeaderCell>Artist</TableHeaderCell>
          <TableHeaderCell>Album</TableHeaderCell>
          <TableHeaderCell numeric>Length</TableHeaderCell>
          <TableHeaderCell>Jingle</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Actions</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {tracks.map((track) => (
          <TableRow key={track.id} selected={selected.has(track.id)}>
            <TableCell>
              <Checkbox label="" aria-label={`Select ${track.title}`} checked={selected.has(track.id)} onCheckedChange={() => onToggle(track.id)} className="min-h-0" />
            </TableCell>
            <TableCell className="font-semibold">{track.title}</TableCell>
            <TableCell>{track.artist}</TableCell>
            <TableCell>{track.album}</TableCell>
            <TableCell numeric>{lengthText(track.durationMs)}</TableCell>
            <TableCell>{track.isJingle ? <StatusBadge signal="synced">Jingle</StatusBadge> : <span className="text-fg-muted">No</span>}</TableCell>
            <TableCell>
              <Button variant="secondary" aria-label={`Edit ${track.title}`} onClick={() => onEdit(track)}>
                Edit
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

type BodyProps = RowsProps & { state: LibraryListState; filtered: boolean; reload: () => void; more: () => void; onClear: () => void };

function Body({ state, filtered, reload, more, onClear, ...rows }: BodyProps) {
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading tracks" className="flex flex-col gap-2">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState title="Could not load tracks" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (state.tracks.length === 0) {
    return filtered ? (
      <EmptyState title="No tracks match." action={<Button variant="secondary" onClick={onClear}>Clear filters</Button>}>
        Try another search or filter.
      </EmptyState>
    ) : (
      <EmptyState title="Your library is empty.">Add tracks to start the station.</EmptyState>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Rows {...rows} tracks={state.tracks} />
      {state.moreFailed ? <ErrorState title="Could not load more">Try again in a moment.</ErrorState> : null}
      {state.next === null ? null : (
        <Button variant="secondary" onClick={more} disabled={state.loadingMore} focusableWhenDisabled className="self-start">
          {state.loadingMore ? "Loading" : "Show more"}
        </Button>
      )}
    </div>
  );
}

/** Hands the table's reload to the page around the screen, if it asked for it. */
function shareReload(ref: MutableRefObject<(() => void) | null> | undefined, reload: () => void): void {
  if (ref !== undefined) ref.current = reload;
}

/**
 * The Admin Library screen (ux-spec 5.2): find, edit and delete tracks. `addTracks` is the slot for the Add tracks button
 * and `uploads` the panel above the table (the Add tracks flow fills both). `reloadRef` receives the table's reload so the flow can refresh it.
 */
export function LibraryScreen({ addTracks, uploads, reloadRef }: { addTracks?: ReactNode; uploads?: ReactNode; reloadRef?: MutableRefObject<(() => void) | null> }) {
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [jingle, setJingle] = useState<JingleFilter>("all");
  const { state, reload, more } = useTrackList(search, jingle);
  shareReload(reloadRef, reload);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<TrackRow | null>(null);
  const removal = useLibraryAction();
  const searchRef = useRef<HTMLFormElement>(null);

  // Forget a selection that is no longer on screen (a new search, or tracks that were deleted).
  useEffect(() => {
    if (state.status !== "ready") return;
    const shown = new Set(state.tracks.map((t) => t.id));
    setSelected((now) => (now.size === 0 || [...now].every((id) => shown.has(id)) ? now : new Set([...now].filter((id) => shown.has(id)))));
  }, [state]);

  const shown = state.status === "ready" ? state.tracks : [];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSearch(typed.trim());
  };
  const toggle = (id: string) =>
    setSelected((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = () => setSelected((now) => (shown.length > 0 && shown.every((t) => now.has(t.id)) ? new Set() : new Set(shown.map((t) => t.id))));
  const remove = () => {
    void removal.run("/api/admin/library/delete", { ids: [...selected] }).then((result) => {
      if (result?.kind !== "ok") return;
      setSelected(new Set());
      reload();
      searchRef.current?.querySelector("input")?.focus();
    });
  };
  const count = selected.size;
  const filtered = search !== "" || jingle !== "all";
  // The row as last loaded, so a save shows the new values if the dialog stays open.
  const editing = (state.status === "ready" ? state.tracks.find((t) => t.id === opened?.id) : undefined) ?? opened;

  return (
    <>
      <TopBar
        title="Library"
        tools={
          <>
            <form ref={searchRef} role="search" onSubmit={submit} className="min-w-0 flex-1">
              <TextField label="Search tracks" hideLabel type="search" name="search" placeholder="Search title, artist or album" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </form>
            <Tabs variant="segmented" label="Filter by jingle" items={FILTERS} value={jingle} onValueChange={(id) => setJingle(id as JingleFilter)} />
          </>
        }
        {...(addTracks === undefined ? {} : { end: addTracks })}
      />
      <div className="flex min-w-0 flex-col gap-4 p-4 tablet:p-6">
        {uploads}
        {count === 0 ? null : (
          <div className="flex min-w-0 flex-wrap items-center gap-3" role="group" aria-label="Selected tracks">
            <p role="status" className="text-body font-semibold text-fg">{count === 1 ? "1 track selected" : `${count} tracks selected`}</p>
            <ConfirmDialog
              trigger={<Button variant="danger" disabled={removal.pending} focusableWhenDisabled>Delete</Button>}
              title={count === 1 ? "Delete 1 track?" : `Delete ${count} tracks?`}
              description="They are also removed from playlists. This cannot be undone."
              confirmLabel={count === 1 ? "Delete track" : "Delete tracks"}
              cancelLabel="Keep tracks"
              onConfirm={remove}
            />
            <Button variant="secondary" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
          </div>
        )}
        {removal.outcome === null || removal.outcome.kind === "ok" ? null : <Notice tone="error">{deleteMessage(removal.outcome)}</Notice>}
        <Body
          state={state}
          filtered={filtered}
          reload={reload}
          more={more}
          onClear={() => {
            setTyped("");
            setSearch("");
            setJingle("all");
          }}
          tracks={shown}
          selected={selected}
          onToggle={toggle}
          onToggleAll={toggleAll}
          onEdit={setOpened}
        />
      </div>
      <EditTrackDialog track={editing} onClose={() => setOpened(null)} onSaved={reload} />
    </>
  );
}
