import { useCallback, useEffect, useRef, useState } from "react";
import { Button, IconButton } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Spinner } from "../../../shared/ui/loading";
import { Cover, SongText } from "../../../shared/ui/media";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { Panel } from "../../../shared/ui/workspace";
import type { FoundTrack } from "../model/queueApi";
import { clockText, studioQueue } from "../model/show";

type Found = { readonly status: "loading" } | { readonly status: "failed" } | { readonly status: "ready"; readonly tracks: readonly FoundTrack[] };

const nameOf = (track: FoundTrack): string => (track.artist === "" ? track.title : `${track.artist}, ${track.title}`);

const WAIT_MS = 250;

function Results({ found, onAdd, busy, retry }: { found: Found; onAdd: (track: FoundTrack, position: "next" | "end") => void; busy: boolean; retry: () => void }) {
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
    <ul aria-label="Library tracks" className="flex min-w-0 flex-col">
      {found.tracks.map((track) => (
        <li key={track.id} className="flex min-w-0 items-center gap-3 rounded-control py-1.5 hover:bg-control-hover">
          <Cover url={track.coverUrl} />
          <SongText title={track.title} artist={track.artist} {...(track.durationMs === null ? {} : { meta: clockText(track.durationMs) })} />
          <span className="flex shrink-0 gap-0.5">
            <IconButton icon="top" label={`Play next: ${nameOf(track)}`} title="Play next" disabled={busy} focusableWhenDisabled onClick={() => onAdd(track, "next")} />
            <IconButton icon="plus" label={`Add to the end: ${nameOf(track)}`} title="Add to the end" disabled={busy} focusableWhenDisabled onClick={() => onAdd(track, "end")} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The Library beside the queue, always in reach: search, then put a song next or at the end. */
export function AddPanel({ onAdd }: { onAdd: (trackId: string, position: "next" | "end") => Promise<boolean> }) {
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<Found>({ status: "loading" });
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const search = useCallback(async (text: string): Promise<void> => {
    const mine = (latest.current += 1);
    const tracks = await studioQueue.search(text.trim(), AbortSignal.timeout(10_000)).catch(() => null);
    // An older search that answers late does not replace a newer one.
    if (mine === latest.current) setFound(tracks === null ? { status: "failed" } : { status: "ready", tracks });
  }, []);
  useEffect(() => {
    const wait = setTimeout(() => void search(term), term === "" ? 0 : WAIT_MS);
    return () => clearTimeout(wait);
  }, [term, search]);

  const add = async (track: FoundTrack, position: "next" | "end"): Promise<void> => {
    setBusy(true);
    const added = await onAdd(track.id, position);
    setBusy(false);
    setSaid(added ? `Added "${track.title}".` : "That did not work. Try again.");
  };
  return (
    <Panel title="Add music">
      <div role="search">
        <TextField label="Search the Library" hideLabel placeholder="Search the Library" name="queue-track-search" type="search" value={term} onChange={(e) => setTerm(e.target.value)} />
      </div>
      <p role="status" className="min-w-0 text-caption text-fg-muted empty:hidden">
        {said}
      </p>
      <Results found={found} busy={busy} onAdd={(track, position) => void add(track, position)} retry={() => void search(term)} />
    </Panel>
  );
}
