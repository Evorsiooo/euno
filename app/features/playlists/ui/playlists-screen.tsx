import { useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Icon } from "../../../shared/ui/icons";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { isRowClick, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { TopBar } from "../../../shared/ui/top-bar";
import { modeText, type Limits, type PlaylistRow } from "../model/playlistsApi";
import { usePlaylistList } from "../model/usePlaylists";
import { PlaylistEditor } from "./playlist-editor";

function Rows({ playlists, onOpen }: { playlists: readonly PlaylistRow[]; onOpen: (id: string) => void }) {
  return (
    <Table label="Playlists" columns="fixed">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell className="hidden w-1/3 desktop:table-cell">How it plays</TableHeaderCell>
          <TableHeaderCell numeric className="w-20">Tracks</TableHeaderCell>
          <TableHeaderCell className="hidden w-20 desktop:table-cell">Status</TableHeaderCell>
          <TableHeaderCell className="w-24">
            <span className="sr-only">Actions</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {playlists.map((playlist) => (
          <TableRow key={playlist.id} className="cursor-pointer" onClick={(e) => isRowClick(e.target) && onOpen(playlist.id)}>
            <TableCell className="font-semibold">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                <span className="min-w-0 truncate">{playlist.name}</span>
                {playlist.mode === "fallback" ? <StatusBadge signal="synced">Fallback</StatusBadge> : null}
              </span>
              {/* On a narrower window how it plays and whether it is off move under the name, where their columns are hidden. */}
              <span className="block truncate text-caption font-normal text-fg-muted desktop:hidden">
                {playlist.enabled ? modeText(playlist) : `Off. ${modeText(playlist)}`}
              </span>
            </TableCell>
            <TableCell truncate className="hidden desktop:table-cell">{modeText(playlist)}</TableCell>
            <TableCell numeric className="text-fg-muted">{playlist.trackCount}</TableCell>
            <TableCell className="hidden text-fg-muted desktop:table-cell">{playlist.enabled ? "On" : "Off"}</TableCell>
            <TableCell className="text-right">
              <Button variant="secondary" aria-label={`Edit ${playlist.name}`} className="whitespace-nowrap" onClick={() => onOpen(playlist.id)}>
                Edit
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The Admin "Playlists" screen (ux-spec 5.3): what Auto-DJ plays and how. */
export function PlaylistsScreen() {
  const { state, reload } = usePlaylistList();
  // `null` is the list; "new" is an empty editor; anything else is the id of a playlist being edited.
  const [open, setOpen] = useState<string | null>(null);
  // A playlist just created opens once the list has read it back, so the editor never flashes the list in between.
  const [created, setCreated] = useState<string | null>(null);
  useEffect(() => {
    if (created !== null && state.status === "ready" && state.playlists.some((p) => p.id === created)) {
      setOpen(created);
      setCreated(null);
    }
  }, [created, state]);

  if (open !== null && state.status === "ready") {
    const playlist = state.playlists.find((p) => p.id === open) ?? null;
    if (open === "new" || playlist !== null) {
      return <PlaylistEditor playlist={playlist} limits={state.limits} atLimit={state.playlists.length >= state.limits.maxPlaylists} onChanged={reload} onOpen={setCreated} onBack={() => setOpen(null)} />;
    }
  }
  const limits: Limits | null = state.status === "ready" ? state.limits : null;
  return (
    <>
      <TopBar
        title="Playlists"
        end={
          <Button variant="primary" disabled={limits === null} focusableWhenDisabled onClick={() => setOpen("new")}>
            <Icon name="plus" />
            New playlist
          </Button>
        }
      />
      <div className="min-w-0 flex-1 bg-surface">
        {state.status === "loading" ? (
          <div role="status" aria-label="Loading playlists" className="flex flex-col gap-2 p-3">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : state.status === "error" ? (
          <ErrorState className="m-3" title="Could not load playlists" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : state.playlists.length === 0 ? (
          <EmptyState className="m-3" title="No playlists yet" action={<Button variant="primary" onClick={() => setOpen("new")}>New playlist</Button>}>
            Make one to choose what plays between shows.
          </EmptyState>
        ) : (
          <Rows playlists={state.playlists} onOpen={setOpen} />
        )}
      </div>
    </>
  );
}
