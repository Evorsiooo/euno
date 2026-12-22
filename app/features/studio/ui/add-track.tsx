import { useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Spinner } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import type { FoundTrack } from "../model/queueApi";
import { studioQueue } from "../model/show";

type Found = { readonly status: "idle" } | { readonly status: "loading" } | { readonly status: "failed" } | { readonly status: "ready"; readonly tracks: readonly FoundTrack[] };

const nameOf = (track: FoundTrack): string => (track.artist === "" ? track.title : `${track.artist}, ${track.title}`);

function Results({ found, onAdd, busy, retry }: { found: Found; onAdd: (track: FoundTrack, position: "next" | "end") => void; busy: boolean; retry: () => void }) {
  if (found.status === "idle") return null;
  if (found.status === "loading") return <Spinner label="Searching" />;
  if (found.status === "failed") {
    return (
      <ErrorState title="Could not search the Library" action={<Button onClick={retry}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (found.tracks.length === 0) return <EmptyState title="No tracks match.">Try another search.</EmptyState>;
  return (
    <ul className="flex min-w-0 flex-col">
      {found.tracks.map((track) => (
        <li key={track.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-line py-2 last:border-b-0">
          <span className="min-w-0 flex-1 basis-40 break-anywhere">{nameOf(track)}</span>
          <span className="flex gap-2">
            <Button aria-label={`Play next: ${nameOf(track)}`} disabled={busy} focusableWhenDisabled onClick={() => onAdd(track, "next")}>
              Play next
            </Button>
            <Button aria-label={`Add to the end: ${nameOf(track)}`} disabled={busy} focusableWhenDisabled onClick={() => onAdd(track, "end")}>
              Add
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "Add track": search the Library, then put a song next or at the end of the queue. */
export function AddTrack({ onAdd }: { onAdd: (trackId: string, position: "next" | "end") => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<Found>({ status: "idle" });
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);

  const search = async (text: string): Promise<void> => {
    setFound({ status: "loading" });
    const tracks = await studioQueue.search(text.trim(), AbortSignal.timeout(10_000)).catch(() => null);
    setFound(tracks === null ? { status: "failed" } : { status: "ready", tracks });
  };
  const opened = (next: boolean): void => {
    setOpen(next);
    setSaid("");
    if (next) void search(term);
  };
  const add = async (track: FoundTrack, position: "next" | "end"): Promise<void> => {
    setBusy(true);
    const added = await onAdd(track.id, position);
    setBusy(false);
    setSaid(added ? `Added "${track.title}".` : "That did not work. Try again.");
  };
  return (
    <>
      <Button onClick={() => opened(true)}>Add track</Button>
      <Dialog open={open} onOpenChange={opened} title="Add track" closeLabel="Done">
        <form
          role="search"
          className="flex min-w-0 items-end gap-3"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void search(term);
          }}
        >
          <TextField label="Search the Library" name="queue-track-search" type="search" value={term} onChange={(e) => setTerm(e.target.value)} className="min-w-0 flex-1" />
          <Button type="submit">Search</Button>
        </form>
        <p role="status" className="min-w-0 text-fg-muted empty:hidden">
          {said}
        </p>
        <Results found={found} busy={busy} onAdd={(track, position) => void add(track, position)} retry={() => void search(term)} />
      </Dialog>
    </>
  );
}
