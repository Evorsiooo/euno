import { useEffect, useRef, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { LoadingRows } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { Strip } from "../../../shared/ui/strip";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { dateText } from "../../../shared/ui/time";
import { Checkbox } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { lengthText } from "../model/cues";
import { deleteForGood, emptyTrash, useTrashList, type TrashedRow, type TrashState } from "../model/trash";
import { useLibraryAction } from "../model/useLibrary";
import { ShowMore } from "../../../shared/ui/show-more";

const songs = (count: number): string => (count === 1 ? "1 song" : `${count} songs`);
const sizeText = (bytes: number): string => (bytes >= 1_000_000_000 ? `${(bytes / 1_000_000_000).toFixed(1)} GB` : `${Math.ceil(bytes / 1_000_000)} MB`);

/** What happens to the songs shown here. */
function keepText(keepDays: number): string {
  if (keepDays === 0) return "Songs stay here until you delete them.";
  return keepDays === 1 ? "Songs here are deleted for good after 1 day." : `Songs here are deleted for good after ${keepDays} days.`;
}

type RowsProps = { tracks: readonly TrashedRow[]; selected: ReadonlySet<string>; onToggle: (id: string) => void; onToggleAll: () => void };

function Rows({ tracks, selected, onToggle, onToggleAll }: RowsProps) {
  const all = tracks.length > 0 && tracks.every((t) => selected.has(t.id));
  return (
    <div className="@container min-w-0">
      <Table label="Songs in the trash" columns="fixed">
        <TableHead>
          <TableRow className="hover:bg-surface-muted">
            <TableHeaderCell className="w-12">
              <Checkbox label="" aria-label="Select all shown songs" checked={all} indeterminate={!all && tracks.some((t) => selected.has(t.id))} onCheckedChange={onToggleAll} />
            </TableHeaderCell>
            <TableHeaderCell>Title</TableHeaderCell>
            <TableHeaderCell className="hidden w-1/4 wide:table-cell">Artist</TableHeaderCell>
            <TableHeaderCell numeric className="w-16 @max-cramped:hidden tablet:w-22">Length</TableHeaderCell>
            <TableHeaderCell className="hidden w-30 tablet:table-cell">Deleted</TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {tracks.map((track) => (
            <TableRow key={track.id} selected={selected.has(track.id)}>
              <TableCell>
                <Checkbox label="" aria-label={`Select ${track.title}`} checked={selected.has(track.id)} onCheckedChange={() => onToggle(track.id)} />
              </TableCell>
              <TableCell>
                <span className="block min-w-0 font-semibold break-anywhere">{track.title}</span>
                <span className="block text-caption break-anywhere text-fg-muted wide:hidden">{track.artist}</span>
                <span className="block text-caption text-fg-muted tablet:hidden">Deleted {dateText(track.deletedAtUtcMs)}</span>
              </TableCell>
              <TableCell truncate className="hidden wide:table-cell">{track.artist}</TableCell>
              <TableCell numeric className="whitespace-nowrap text-fg-muted @max-cramped:hidden">{lengthText(track.durationMs)}</TableCell>
              <TableCell className="hidden whitespace-nowrap text-fg-muted tablet:table-cell">{dateText(track.deletedAtUtcMs)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Body({ state, reload, more, ...rows }: Omit<RowsProps, "tracks"> & { state: TrashState; reload: () => void; more: () => void }) {
  if (state.status === "loading") {
    return (
      <LoadingRows label="Loading the trash" className="p-3" />
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState className="m-3" title="Could not load the trash" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (state.tracks.length === 0) {
    return (
      <EmptyState className="m-3" title="The trash is empty.">
        {keepText(state.keepDays)}
      </EmptyState>
    );
  }
  return (
    <div className="flex min-w-0 flex-col">
      <p className="px-3 py-2 text-caption text-fg-muted tablet:px-5">
        {songs(state.total)}, {sizeText(state.bytes)}. {keepText(state.keepDays)}
      </p>
      <Rows {...rows} tracks={state.tracks} />
      {state.moreFailed ? <ErrorState compact title="Could not load more">Try again in a moment.</ErrorState> : null}
      {state.next === null ? null : (
        <ShowMore busy={state.loadingMore} onClick={more} />
      )}
    </div>
  );
}

/** Deleting for good: several requests in turn, so it says it is working and whether it finished. */
function useDeleting(done: () => void) {
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const run = (work: (signal: AbortSignal) => Promise<string>) => {
    const controller = new AbortController();
    running.current = controller;
    setState("working");
    void work(controller.signal)
      .then((result) => {
        setState(result === "ok" ? "idle" : "failed");
        done();
      })
      .catch(() => undefined);
  };
  return { working: state === "working", failed: state === "failed", run };
}

function Failure({ shown }: { shown: boolean }) {
  return shown ? (
    <div className="min-w-0 p-3">
      <Notice tone="error">That did not work. Try again in a moment.</Notice>
    </div>
  ) : null;
}

function Header({ total, busy, working, onBack, onEmpty }: { total: number; busy: boolean; working: boolean; onBack: () => void; onEmpty: () => void }) {
  return (
    <TopBar
      title="Trash"
      beside={
        <Button variant="quiet" onClick={onBack}>
          Back to Library
        </Button>
      }
      end={
        total === 0 ? undefined : (
          <ConfirmDialog
            trigger={<Button variant="danger" disabled={busy} focusableWhenDisabled>{working ? "Deleting" : "Empty trash"}</Button>}
            title="Empty the trash?"
            description={`${songs(total)} will be deleted for good. This cannot be undone.`}
            confirmLabel="Delete for good"
            cancelLabel="Keep songs"
            onConfirm={onEmpty}
          />
        )
      }
    />
  );
}

/** What can be done with the selected songs. */
function Picked({ ids, busy, mayDelete, onRestore, onDelete, onClear }: { ids: readonly string[]; busy: boolean; mayDelete: boolean; onRestore: () => void; onDelete: () => void; onClear: () => void }) {
  return (
    <Strip tone="accent" role="group" aria-label="Selected songs">
      <p role="status" className="mr-2 font-semibold text-fg">{ids.length === 1 ? "1 song selected" : `${ids.length} songs selected`}</p>
      <Button disabled={busy || ids.length > 90} focusableWhenDisabled onClick={onRestore}>
        Restore
      </Button>
      {!mayDelete ? null : (
        <ConfirmDialog
          trigger={<Button variant="danger" disabled={busy || ids.length > 90} focusableWhenDisabled>Delete for good</Button>}
          title={`Delete ${songs(ids.length)} for good?`}
          description="This cannot be undone."
          confirmLabel="Delete for good"
          cancelLabel="Keep songs"
          onConfirm={onDelete}
        />
      )}
      <Button variant="quiet" onClick={onClear}>
        Clear selection
      </Button>
    </Strip>
  );
}

/** The song trash (ux-spec 5.2): put songs back, or delete them for good. */
export function TrashScreen({ onBack, mayDelete = true }: { onBack: () => void; /** Deleting for good is an admin's. */ mayDelete?: boolean }) {
  const { state, reload, more } = useTrashList();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const action = useLibraryAction();
  const deleting = useDeleting(() => {
    setSelected(new Set());
    reload();
  });
  const shown = state.status === "ready" ? state.tracks : [];
  const picked = shown.filter((t) => selected.has(t.id));
  const busy = action.pending || deleting.working;
  // Newest first, so this takes in everything that was in the trash when the list was read.
  const before = (shown[0]?.deletedAtUtcMs ?? 0) + 1;
  const restore = () =>
    void action.run("/api/admin/trash/restore", { ids: picked.map((t) => t.id) }).then(() => {
      setSelected(new Set());
      reload();
    });
  const toggle = (id: string) =>
    setSelected((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = () => setSelected((now) => (shown.every((t) => now.has(t.id)) ? new Set() : new Set(shown.slice(0, 90).map((t) => t.id))));
  const failed = deleting.failed || (action.outcome !== null && action.outcome.kind !== "ok");

  return (
    <>
      <Header total={state.status === "ready" && mayDelete ? state.total : 0} busy={busy} working={deleting.working} onBack={onBack} onEmpty={() => deleting.run((signal) => emptyTrash(before, signal))} />
      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        {picked.length === 0 ? null : (
          <Picked
            ids={picked.map((t) => t.id)}
            busy={busy}
            mayDelete={mayDelete}
            onRestore={restore}
            onDelete={() => deleting.run((signal) => deleteForGood(picked.map((t) => t.id), signal))}
            onClear={() => setSelected(new Set())}
          />
        )}
        <Failure shown={failed} />
        <Body state={state} reload={reload} more={more} selected={selected} onToggle={toggle} onToggleAll={toggleAll} />
      </div>
    </>
  );
}
