import { useEffect, useRef, useState, type FormEvent, type MutableRefObject, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog, Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { useLeaveGuard } from "../../../shared/ui/use-leave-guard";
import { cx } from "../../../shared/ui/cx";
import { Strip } from "../../../shared/ui/strip";
import { Tabs } from "../../../shared/ui/tabs";
import { TopBar } from "../../../shared/ui/top-bar";
import type { JingleFilter, TrackRow } from "../model/libraryApi";
import { deleteMessage } from "../model/messages";
import { useLibraryAction, useOpenTrack, useTrackList, type LibraryListState } from "../model/useLibrary";
import type { AddResult } from "../model/addToPlaylist";
import { readView, viewAddress } from "../model/view";
import { AddToPlaylist } from "./add-to-playlist";
import { TrackList } from "./track-table";
import { EditTrackPane } from "./edit-track-pane";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "yes", label: "Jingles" },
  { id: "no", label: "Not jingles" },
] as const;

/** What the delete confirmation says about tracks a show relies on. */
function inShowText(picked: readonly TrackRow[]): string {
  const count = picked.filter((t) => t.inShow).length;
  if (count === 0) return "";
  if (picked.length === 1) return " A scheduled show plays a playlist it is in.";
  return ` A scheduled show plays a playlist with ${count} of them.`;
}

type SelectionProps = { picked: readonly TrackRow[]; maxDelete: number | undefined; removal: ReturnType<typeof useLibraryAction>; onRemove: () => void; onClear: () => void; onAdded: () => void };

function Selection({ picked, maxDelete, removal, onRemove, onClear, onAdded }: SelectionProps) {
  const [added, setAdded] = useState<AddResult | null>(null);
  const count = picked.length;
  const tooMany = maxDelete !== undefined && count > maxDelete;
  return (
    <>
      <div role="status" className="min-w-0 px-3 empty:hidden *:my-3">
        {added === null ? null : <Notice tone={added.ok ? "synced" : "error"}>{added.text}</Notice>}
      </div>
      {count === 0 ? null : (
        <Strip tone="accent" role="group" aria-label="Selected tracks">
          <p role="status" className="mr-2 font-semibold text-fg">{count === 1 ? "1 track selected" : `${count} tracks selected`}</p>
          <AddToPlaylist
            trackIds={picked.map((t) => t.id)}
            onDone={(result) => {
              setAdded(result);
              if (result.ok) onAdded();
            }}
          />
          <ConfirmDialog
            trigger={<Button variant="danger" disabled={removal.pending || tooMany} focusableWhenDisabled>Delete</Button>}
            title={count === 1 ? "Delete 1 track?" : `Delete ${count} tracks?`}
            description={`They move to the trash and leave their playlists. You can put them back from there for a while.${inShowText(picked)}`}
            confirmLabel={count === 1 ? "Delete track" : "Delete tracks"}
            cancelLabel="Keep tracks"
            onConfirm={onRemove}
          />
          <Button variant="quiet" onClick={onClear}>
            Clear selection
          </Button>
          {tooMany ? <p className="basis-full text-caption text-fg-muted">Select at most {maxDelete} to delete them.</p> : null}
        </Strip>
      )}
    </>
  );
}

/** Hands the table's reload to the page around the screen, if it asked for it. */
function shareReload(ref: MutableRefObject<(() => void) | null> | undefined, reload: () => void): void {
  if (ref !== undefined) ref.current = reload;
}

/** The ticked rows. A selection that is no longer on screen (a new search, or deleted tracks) is forgotten. */
function useSelection(state: LibraryListState) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (state.status !== "ready") return;
    const ids = new Set(state.tracks.map((t) => t.id));
    setSelected((now) => (now.size === 0 || [...now].every((id) => ids.has(id)) ? now : new Set([...now].filter((id) => ids.has(id)))));
  }, [state]);
  const toggle = (id: string) =>
    setSelected((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = () => {
    const shown = state.status === "ready" ? state.tracks : [];
    setSelected((now) => (shown.length > 0 && shown.every((t) => now.has(t.id)) ? new Set() : new Set(shown.map((t) => t.id))));
  };
  return { selected, setSelected, toggle, toggleAll };
}

/** The words of the question, for unsaved typing, uploads still running, or both. */
function leaveText(dirty: boolean, uploading: boolean) {
  if (!uploading) return { title: "Leave without saving?", description: "Your changes to this track are not saved.", keep: "Keep editing", go: "Leave without saving" };
  const lost = dirty ? " Your changes to this track are not saved either." : "";
  return { title: "Uploads are still running", description: `Leave anyway? Files that have not finished are lost.${lost}`, keep: "Stay", go: "Leave" };
}

function LeaveDialog({ leave, dirty, uploading, onStay, onLeave }: { leave: (() => void) | null; dirty: boolean; uploading: boolean; onStay: () => void; onLeave: (go: () => void) => void }) {
  const text = leaveText(dirty, uploading);
  return (
    <Dialog open={leave !== null} onOpenChange={(open) => (open ? undefined : onStay())} title={text.title} description={text.description} closeLabel={text.keep}>
      <Button variant="danger" className="self-start" onClick={() => leave !== null && onLeave(leave)}>
        {text.go}
      </Button>
    </Dialog>
  );
}

/** Asks before unsaved typing or running uploads are left behind. */
function useLeaveQuestion(dirty: boolean, uploading: boolean) {
  // What to do once the person agrees: open another track, close, or leave the screen.
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  useLeaveGuard(dirty, (leave) => setLeaving(() => leave), undefined, uploading);
  return { leaving, setLeaving };
}

const isFiltered = (view: { q: string; jingle: JingleFilter }) => view.q !== "" || view.jingle !== "all";

function removeTracks(removal: ReturnType<typeof useLibraryAction>, picked: readonly TrackRow[], done: () => void): void {
  void removal.run("/api/admin/library/delete", { ids: picked.map((t) => t.id) }).then((result) => (result?.kind === "ok" ? done() : undefined));
}

const limitsOf = (state: LibraryListState) => (state.status === "ready" ? state.limits : null);

export type LibraryScreenProps = {
  addTracks?: ReactNode;
  uploads?: ReactNode;
  /** Added under the open track's form (optional modules). */
  trackExtra?: (trackId: string) => ReactNode;
  /** A switched-on module puts off-air tracks back itself, so the Library does not offer to. */
  putBackElsewhere: boolean;
  /** Uploads are on their way: leaving the screen asks first. */
  uploading?: boolean;
  reloadRef?: MutableRefObject<(() => void) | null>;
  /** The query part of the address. */
  search: string;
  onNavigate: (address: string, options?: { readonly keepScroll?: boolean; readonly force?: boolean }) => void;
};

/**
 * The Admin Library screen (ux-spec 5.2): find, edit and delete tracks. `addTracks` is the slot for the Add tracks button
 * and `uploads` the panel above the table (the Add tracks flow fills both). `reloadRef` receives the table's reload so the flow can refresh it.
 */
export function LibraryScreen({ addTracks, uploads, trackExtra, putBackElsewhere, uploading = false, reloadRef, search, onNavigate }: LibraryScreenProps) {
  const view = readView(search);
  const [typed, setTyped] = useState(view.q);
  useEffect(() => setTyped(view.q), [view.q]);
  const go = (change: Partial<typeof view>) => onNavigate(viewAddress({ ...view, ...change }), { keepScroll: true });
  const { state, reload, more } = useTrackList(view.q, view.jingle);
  shareReload(reloadRef, reload);
  const removal = useLibraryAction();
  const [dirty, setDirty] = useState(false);
  const { leaving, setLeaving } = useLeaveQuestion(dirty, uploading);
  const searchRef = useRef<HTMLFormElement>(null);

  const shown = state.status === "ready" ? state.tracks : [];
  const { selected, setSelected, toggle, toggleAll } = useSelection(state);
  const picked = shown.filter((t) => selected.has(t.id));
  const { track: editing, forget } = useOpenTrack(view.track, shown);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    go({ q: typed.trim() });
  };
  // The open track is gone, so there is nothing to ask about saving.
  const closeGone = () => {
    forget();
    setDirty(false);
    onNavigate(viewAddress({ ...view, track: null }), { keepScroll: true, force: true });
  };
  const remove = () =>
    removeTracks(removal, picked, () => {
      if (view.track !== null && selected.has(view.track)) closeGone();
      setSelected(new Set());
      reload();
      searchRef.current?.querySelector("input")?.focus();
    });
  const filtered = isFiltered(view);
  const edit = (track: TrackRow) => go({ track: track.id });
  const close = () => {
    const id = view.track;
    go({ track: null });
    // Back to the row that opened the panel. While something is unsaved the panel stays, and so does the focus.
    if (!dirty) setTimeout(() => document.querySelector<HTMLElement>(`[data-edit="${id}"]`)?.focus(), 0);
  };

  return (
    <>
      <TopBar
        title="Library"
        tools={
          <>
            <div className="order-1 min-w-0 basis-full *:w-full tablet:order-none tablet:basis-auto">
              <Tabs variant="segmented" label="Filter by jingle" items={FILTERS} value={view.jingle} onValueChange={(id) => go({ jingle: id as JingleFilter })} />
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
          <Selection picked={picked} maxDelete={limitsOf(state)?.maxBulkTracks} removal={removal} onRemove={remove} onClear={() => setSelected(new Set())} onAdded={reload} />
          {removal.outcome === null || removal.outcome.kind === "ok" ? null : (
            <div className="min-w-0 p-3">
              <Notice tone="error">{deleteMessage(removal.outcome)}</Notice>
            </div>
          )}
          <TrackList
            state={state}
            filtered={filtered}
            reload={reload}
            more={more}
            onClear={() => {
              setTyped("");
              go({ q: "", jingle: "all" });
            }}
            tracks={shown}
            selected={selected}
            onToggle={toggle}
            onToggleAll={toggleAll}
            onEdit={edit}
            openId={editing?.id ?? null}
          />
        </div>
        <EditTrackPane below={trackExtra} putBackElsewhere={putBackElsewhere} track={editing} maxTagLength={limitsOf(state)?.maxTagLength} onClose={close} onSaved={reload} onDirty={setDirty} />
        <LeaveDialog
          leave={leaving}
          dirty={dirty}
          uploading={uploading}
          onStay={() => setLeaving(null)}
          onLeave={(go) => {
            setDirty(false);
            setLeaving(null);
            go();
          }}
        />
      </div>
    </>
  );
}
