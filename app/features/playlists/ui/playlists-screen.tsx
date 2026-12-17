import { useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { TopBar } from "../../../shared/ui/top-bar";
import { modeText, type Limits, type PlaylistRow } from "../model/playlistsApi";
import { usePlaylistList } from "../model/usePlaylists";
import { PlaylistEditor } from "./playlist-editor";

function Rows({ playlists, onOpen }: { playlists: readonly PlaylistRow[]; onOpen: (id: string) => void }) {
  return (
    <Table label="Playlists">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>How it plays</TableHeaderCell>
          <TableHeaderCell>Tracks</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Actions</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {playlists.map((playlist) => (
          <TableRow key={playlist.id}>
            <TableCell className="font-semibold">
              <span className="flex flex-wrap items-center gap-2">
                {playlist.name}
                {playlist.mode === "fallback" ? <StatusBadge signal="synced">Fallback</StatusBadge> : null}
              </span>
            </TableCell>
            <TableCell>{modeText(playlist)}</TableCell>
            <TableCell>{playlist.trackCount}</TableCell>
            <TableCell>{playlist.enabled ? "On" : "Off"}</TableCell>
            <TableCell>
              <Button variant="secondary" aria-label={`Edit ${playlist.name}`} onClick={() => onOpen(playlist.id)}>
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
            New playlist
          </Button>
        }
      />
      <div className="min-w-0 p-4 tablet:p-6">
        {state.status === "loading" ? (
          <div role="status" aria-label="Loading playlists" className="flex flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : state.status === "error" ? (
          <ErrorState title="Could not load playlists" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : state.playlists.length === 0 ? (
          <EmptyState title="No playlists yet" action={<Button variant="primary" onClick={() => setOpen("new")}>New playlist</Button>}>
            Make one to choose what plays between shows.
          </EmptyState>
        ) : (
          <Rows playlists={state.playlists} onOpen={setOpen} />
        )}
      </div>
    </>
  );
}
