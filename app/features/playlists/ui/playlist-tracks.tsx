import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { clock, failureText, type Limits, type PlaylistRow, type TrackRow } from "../model/playlistsApi";
import { useChange, usePagedTracks, type PagedState } from "../model/usePlaylists";

type Say = (text: string, tone?: "synced" | "error") => void;

function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-2">
      <Skeleton className="h-touch" />
      <Skeleton className="h-touch" />
    </div>
  );
}

function More({ state, more }: { state: Extract<PagedState, { status: "ready" }>; more: () => void }) {
  return (
    <>
      {state.moreFailed ? <ErrorState title="Could not load more">Try again in a moment.</ErrorState> : null}
      {state.next === null ? null : (
        <Button variant="secondary" onClick={more} disabled={state.loadingMore} focusableWhenDisabled className="m-3 self-start">
          {state.loadingMore ? "Loading" : "Show more"}
        </Button>
      )}
    </>
  );
}

function trackLine(track: TrackRow): string {
  return track.artist === "" ? track.title : `${track.title} by ${track.artist}`;
}

/** Search the Library and add tracks to the playlist. Each Add happens at once. */
function AddTracks({ playlist, say, onAdded }: { playlist: PlaylistRow; say: Say; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [shown, setShown] = useState("");
  const { state, reload, more } = usePagedTracks(open ? `/api/admin/library${shown === "" ? "" : `?search=${encodeURIComponent(shown)}`}` : null);
  const change = useChange();
  const [inside, setInside] = useState("");
  const add = (track: TrackRow) =>
    void change.run("/api/admin/playlists/tracks/add", { id: playlist.id, trackIds: [track.id] }).then((result) => {
      if (result === null) return;
      if (result.outcome !== "ok") {
        setInside(failureText(result.outcome));
        return say(failureText(result.outcome), "error");
      }
      const added = (result.body as { added?: unknown } | null)?.added;
      const text = added === 0 ? `"${track.title}" is already in this playlist.` : `Added "${track.title}".`;
      setInside(text);
      say(text);
      onAdded();
    });
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        Add tracks
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Add tracks" description="Search the Library, then press Add on a track." closeLabel="Done">
        <form
          role="search"
          className="flex min-w-0 items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setShown(term.trim());
          }}
        >
          <TextField label="Search the Library" name="playlist-track-search" type="search" value={term} onChange={(e) => setTerm(e.target.value)} className="min-w-0 flex-1" />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        <p role="status" aria-live="polite" className="min-w-0 text-body text-fg-muted empty:hidden">
          {inside}
        </p>
        {state.status === "loading" ? (
          <Loading label="Loading tracks" />
        ) : state.status === "error" ? (
          <ErrorState title="Could not load tracks" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : state.tracks.length === 0 ? (
          <EmptyState title="No tracks match.">{shown === "" ? "Add tracks to the Library first." : "Try another search."}</EmptyState>
        ) : (
          <div className="flex min-w-0 flex-col gap-2">
            <ul className="flex max-h-96 min-w-0 flex-col gap-2 overflow-y-auto">
              {state.tracks.map((track) => (
                <li key={track.id} className="flex min-w-0 items-center justify-between gap-3">
                  <span className="min-w-0 break-anywhere">{trackLine(track)}</span>
                  <Button variant="secondary" aria-label={`Add ${trackLine(track)}`} disabled={change.pending} focusableWhenDisabled onClick={() => add(track)}>
                    Add
                  </Button>
                </li>
              ))}
            </ul>
            <More state={state} more={more} />
          </div>
        )}
      </Dialog>
    </>
  );
}

/** The tracks of one playlist: remove, and for Sequential move up and down (ux-spec 5.3). */
export function PlaylistTracks({ playlist, limits, onChanged }: { playlist: PlaylistRow; limits: Limits; onChanged: () => void }) {
  const { state, reload, more } = usePagedTracks(`/api/admin/playlists/tracks?id=${playlist.id}`);
  const change = useChange();
  const [note, setNote] = useState<{ readonly text: string; readonly tone: "synced" | "error" } | null>(null);
  const say: Say = (text, tone = "synced") => setNote({ text, tone });
  const sequential = playlist.mode === "sequential";
  const after = () => {
    reload();
    onChanged();
  };
  const act = (path: string, body: Record<string, unknown>, done: string) =>
    void change.run(path, { id: playlist.id, ...body }).then((result) => {
      if (result === null) return;
      if (result.outcome !== "ok") return say(failureText(result.outcome), "error");
      say(done);
      after();
    });
  return (
    <section aria-labelledby="playlist-tracks-title" className="flex min-w-0 flex-col border-t border-line">
      <div className="flex min-h-bar flex-wrap items-center justify-between gap-3 border-b border-line px-3 py-2 tablet:px-5">
        <h2 id="playlist-tracks-title" className="text-title font-semibold">
          Tracks ({playlist.trackCount})
        </h2>
        <AddTracks playlist={playlist} say={say} onAdded={after} />
      </div>
      <div role="status" aria-live="polite" className="min-w-0 empty:hidden *:m-3">
        {note === null ? null : <Notice tone={note.tone}>{note.text}</Notice>}
      </div>
      {state.status === "loading" ? (
        <div className="p-3">
          <Loading label="Loading the tracks of this playlist" />
        </div>
      ) : state.status === "error" ? (
        <ErrorState className="m-3" title="Could not load tracks" action={<Button onClick={reload}>Try again</Button>}>
          Check your connection and try again.
        </ErrorState>
      ) : state.tracks.length === 0 ? (
        <EmptyState className="m-3" title="No tracks yet">Use Add tracks to choose from the Library. You can add up to {limits.maxTracksPerChange} at a time.</EmptyState>
      ) : (
        <div className="flex min-w-0 flex-col">
          <ol className="flex min-w-0 flex-col">
            {state.tracks.map((track, index) => (
              <li key={track.id} className="flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-3 border-b border-line px-3 py-1 tablet:px-5">
                <span className="min-w-0 break-anywhere">
                  {trackLine(track)} <span className="text-fg-muted">({clock(track.durationMs)})</span>
                </span>
                <span className="flex flex-wrap gap-2">
                  {sequential ? (
                    <>
                      <Button variant="secondary" aria-label={`Move ${trackLine(track)} up`} disabled={change.pending || index === 0} focusableWhenDisabled onClick={() => act("/api/admin/playlists/tracks/move", { trackId: track.id, direction: "up" }, `Moved "${track.title}" up.`)}>
                        Up
                      </Button>
                      <Button variant="secondary" aria-label={`Move ${trackLine(track)} down`} disabled={change.pending || (index === state.tracks.length - 1 && state.next === null)} focusableWhenDisabled onClick={() => act("/api/admin/playlists/tracks/move", { trackId: track.id, direction: "down" }, `Moved "${track.title}" down.`)}>
                        Down
                      </Button>
                    </>
                  ) : null}
                  <Button variant="secondary" aria-label={`Remove ${trackLine(track)}`} disabled={change.pending} focusableWhenDisabled onClick={() => act("/api/admin/playlists/tracks/remove", { trackIds: [track.id] }, `Removed "${track.title}".`)}>
                    Remove
                  </Button>
                </span>
              </li>
            ))}
          </ol>
          <More state={state} more={more} />
        </div>
      )}
    </section>
  );
}
