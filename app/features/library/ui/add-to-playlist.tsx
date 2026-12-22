import { useEffect, useRef, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Skeleton } from "../../../shared/ui/loading";
import { ErrorState } from "../../../shared/ui/states";
import { addToPlaylist, choicesFromAnswer, type AddResult, type Choices, type PlaylistChoice } from "../model/addToPlaylist";
import { send } from "../model/libraryApi";

/** "Add to playlist" for the selected tracks: a list of the playlists to pick one from. */
export function AddToPlaylist({ trackIds, onDone }: { trackIds: readonly string[]; onDone: (result: AddResult) => void }) {
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choices | "loading" | "error">("loading");
  const [round, setRound] = useState(0);
  const [pending, setPending] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setChoices("loading");
    send("GET", "/api/admin/playlists", undefined, controller.signal)
      .then((reply) => setChoices((reply?.status === 200 ? choicesFromAnswer(reply.body) : null) ?? "error"))
      .catch(() => undefined);
    return () => controller.abort();
  }, [open, round]);

  const pick = (playlist: PlaylistChoice, perRequest: number) => {
    if (running.current !== null) return;
    const controller = new AbortController();
    running.current = controller;
    setPending(true);
    addToPlaylist(playlist, trackIds, perRequest, controller.signal)
      .then((result) => {
        running.current = null;
        setPending(false);
        setOpen(false);
        onDone(result);
      })
      .catch(() => undefined);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen} trigger={<Button variant="secondary">Add to playlist</Button>} title="Add to playlist" closeLabel="Close">
      {choices === "loading" ? (
        <div role="status" aria-label="Loading playlists" className="flex flex-col gap-2">
          <Skeleton className="h-touch" />
          <Skeleton className="h-touch" />
        </div>
      ) : choices === "error" ? (
        <ErrorState title="Could not load playlists" action={<Button onClick={() => setRound((n) => n + 1)}>Try again</Button>}>
          Check your connection and try again.
        </ErrorState>
      ) : choices.playlists.length === 0 ? (
        <p className="text-fg-muted">No playlists yet. Make one on the Playlists screen.</p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-2">
          {choices.playlists.map((playlist) => (
            <li key={playlist.id} className="flex min-w-0">
              <Button variant="secondary" className="min-w-0 flex-1 break-anywhere" disabled={pending} focusableWhenDisabled onClick={() => pick(playlist, choices.perRequest)}>
                {playlist.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
