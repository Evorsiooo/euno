import { useEffect, useRef, useState, type FormEvent, type MutableRefObject, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { Cover } from "../../../shared/ui/media";
import { ConfirmDialog, Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { useLeaveGuard } from "../../../shared/ui/use-leave-guard";
import { cx } from "../../../shared/ui/cx";
import { Strip } from "../../../shared/ui/strip";
import { isRowClick, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { Tabs } from "../../../shared/ui/tabs";
import { Checkbox } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { lengthText } from "../model/cues";
import type { JingleFilter, TrackRow } from "../model/libraryApi";
import { deleteMessage } from "../model/messages";
import { useLibraryAction, useTrackList, type LibraryListState } from "../model/useLibrary";
import { EditTrackPane } from "./edit-track-pane";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "yes", label: "Jingles" },
  { id: "no", label: "Not jingles" },
] as const;

const addedText = (ms: number): string => (ms === 0 ? "" : new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }));

type RowsProps = { tracks: readonly TrackRow[]; selected: ReadonlySet<string>; onToggle: (id: string) => void; onToggleAll: () => void; onEdit: (track: TrackRow) => void; openId: string | null };

function Rows({ tracks, selected, onToggle, onToggleAll, onEdit, openId }: RowsProps) {
  const all = tracks.length > 0 && tracks.every((t) => selected.has(t.id));
  // With a track open the pane needs the room, so album and date give it up.
  const wideOnly = openId === null ? "desktop:table-cell" : "";
  return (
    <Table label="Tracks" columns="fixed">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell className="w-12">
            <Checkbox label="" aria-label="Select all shown tracks" checked={all} onCheckedChange={onToggleAll} />
          </TableHeaderCell>
          <TableHeaderCell>Title</TableHeaderCell>
          <TableHeaderCell className="hidden w-1/4 wide:table-cell">Artist</TableHeaderCell>
          <TableHeaderCell className={cx("hidden w-1/5", wideOnly)}>Album</TableHeaderCell>
          <TableHeaderCell numeric className="w-16 tablet:w-22">Length</TableHeaderCell>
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
              <button type="button" aria-label={`Edit ${track.title}`} data-edit={track.id} onClick={() => onEdit(track)} className="flex min-h-touch w-full min-w-0 items-center gap-3 text-left">
                <Cover url={track.coverUrl} />
                <span className="flex min-w-0 flex-1 flex-col">
                <span className="w-full truncate font-semibold">{track.title}</span>
                {/* Below the wide width the artist and the jingle mark move under the title, where their columns are hidden. */}
                {track.artist === "" && !track.isJingle ? null : (
                  <span className="w-full truncate text-caption text-fg-muted wide:hidden">{[track.artist, track.isJingle ? "Jingle" : ""].filter(Boolean).join(" · ")}</span>
                )}
                </span>
              </button>
            </TableCell>
            <TableCell truncate className="hidden wide:table-cell">{track.artist}</TableCell>
            <TableCell truncate className={cx("hidden text-fg-muted", wideOnly)}>{track.album}</TableCell>
            <TableCell numeric className="whitespace-nowrap text-fg-muted">{lengthText(track.durationMs)}</TableCell>
            <TableCell className="hidden wide:table-cell">
              {track.isJingle ? <span className="rounded-pill bg-synced-soft px-2 py-0.5 text-caption font-semibold text-synced">Jingle</span> : null}
            </TableCell>
            <TableCell className={cx("hidden whitespace-nowrap text-fg-muted", wideOnly)}>{addedText(track.createdAtUtcMs)}</TableCell>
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
      <div role="status" aria-label="Loading tracks" className="flex flex-col gap-2 p-3">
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
    <div className="flex min-w-0 flex-col">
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

function Selection({ count, removal, onRemove, onClear }: { count: number; removal: ReturnType<typeof useLibraryAction>; onRemove: () => void; onClear: () => void }) {
  if (count === 0) return null;
  return (
    <Strip tone="accent" role="group" aria-label="Selected tracks">
      <p role="status" className="mr-2 font-semibold text-fg">{count === 1 ? "1 track selected" : `${count} tracks selected`}</p>
      <ConfirmDialog
        trigger={<Button variant="danger" disabled={removal.pending} focusableWhenDisabled>Delete</Button>}
        title={count === 1 ? "Delete 1 track?" : `Delete ${count} tracks?`}
        description="They are also removed from playlists. This cannot be undone."
        confirmLabel={count === 1 ? "Delete track" : "Delete tracks"}
        cancelLabel="Keep tracks"
        onConfirm={onRemove}
      />
      <Button variant="quiet" onClick={onClear}>
        Clear selection
      </Button>
    </Strip>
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
  const [dirty, setDirty] = useState(false);
  // What to do once the person agrees to drop the unsaved typing: open another track, close, or leave the screen.
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const unlessDirty = (go: () => void) => (dirty ? setLeaving(() => go) : go());
  useLeaveGuard(dirty, (leave) => setLeaving(() => leave));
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
  const filtered = search !== "" || jingle !== "all";
  // The row as last loaded, so a save shows the new values while the panel stays open.
  const editing = (state.status === "ready" ? state.tracks.find((t) => t.id === opened?.id) : undefined) ?? opened;
  const edit = (track: TrackRow) => (track.id === opened?.id ? undefined : unlessDirty(() => setOpened(track)));
  const close = () => {
    const id = opened?.id;
    unlessDirty(() => {
      setOpened(null);
      // Back to the row that opened the panel.
      setTimeout(() => document.querySelector<HTMLElement>(`[data-edit="${id}"]`)?.focus(), 0);
    });
  };

  return (
    <>
      <TopBar
        title="Library"
        tools={
          <>
            <div className="order-1 min-w-0 basis-full *:w-full tablet:order-none tablet:basis-auto">
              <Tabs variant="segmented" label="Filter by jingle" items={FILTERS} value={jingle} onValueChange={(id) => setJingle(id as JingleFilter)} />
            </div>
            <form ref={searchRef} role="search" onSubmit={submit} className="min-w-0 basis-full tablet:max-w-60 tablet:flex-1 tablet:basis-0">
              <TextField label="Search tracks" hideLabel type="search" name="search" placeholder="Search" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </form>
          </>
        }
        {...(addTracks === undefined ? {} : { end: addTracks })}
      />
      <div className="flex min-w-0 flex-1 items-stretch">
        {/* The list and the panel sit side by side on a wide window; below that the panel takes the list's place. */}
        <div className={cx("min-w-0 flex-1 flex-col bg-surface", editing === null ? "flex" : "hidden desktop:flex")}>
          {uploads === undefined ? null : <div className="min-w-0 px-3 *:my-3">{uploads}</div>}
          <Selection count={selected.size} removal={removal} onRemove={remove} onClear={() => setSelected(new Set())} />
          {removal.outcome === null || removal.outcome.kind === "ok" ? null : (
            <div className="min-w-0 p-3">
              <Notice tone="error">{deleteMessage(removal.outcome)}</Notice>
            </div>
          )}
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
            onEdit={edit}
            openId={editing?.id ?? null}
          />
        </div>
        <EditTrackPane track={editing} onClose={close} onSaved={reload} onDirty={setDirty} />
        <Dialog open={leaving !== null} onOpenChange={(open) => (open ? undefined : setLeaving(null))} title="Leave without saving?" description="Your changes to this track are not saved." closeLabel="Keep editing">
          <Button
            variant="danger"
            className="self-start"
            onClick={() => {
              setDirty(false);
              setLeaving(null);
              leaving?.();
            }}
          >
            Leave without saving
          </Button>
        </Dialog>
      </div>
    </>
  );
}
