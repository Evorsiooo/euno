import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Spinner } from "../../../shared/ui/loading";
import { Cover, SongText } from "../../../shared/ui/media";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { Panel } from "../../../shared/ui/workspace";
import type { FoundTrack } from "../model/queueApi";
import { clockText, studioQueue } from "../model/show";
import { screenTimings } from "../../../entities/station/timings";

type Found = { readonly status: "loading" } | { readonly status: "failed" } | { readonly status: "ready"; readonly tracks: readonly FoundTrack[] };

const nameOf = (track: FoundTrack): string => (track.artist === "" ? track.title : `${track.artist}, ${track.title}`);

function Results({ found, actions, retry }: { found: Found; actions: (track: FoundTrack) => ReactNode; retry: () => void }) {
  if (found.status === "loading") return <Spinner label="Searching" />;
  if (found.status === "failed") {
    return (
      <ErrorState compact title="Could not search the Library" action={<Button onClick={retry}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (found.tracks.length === 0) return <EmptyState compact title="No tracks match.">Try another search.</EmptyState>;
  return (
    <ul aria-label="Library tracks" className="@container flex min-w-0 flex-col">
      {found.tracks.map((track) => (
        <li key={track.id} className="flex min-w-0 items-center gap-3 rounded-control py-1.5 hover:bg-control-hover">
          <span className="flex @max-cramped:hidden">
            <Cover url={track.coverUrl} />
          </span>
          <SongText title={track.title} artist={track.artist} {...(track.durationMs === null ? {} : { meta: clockText(track.durationMs) })} />
          <span className="flex shrink-0 gap-0.5">{actions(track)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Search of the Library, with the given buttons on each track found. */
function Search({ actions, said }: { actions: (track: FoundTrack) => ReactNode; said: string }) {
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<Found>({ status: "loading" });
  const latest = useRef(0);

  const search = useCallback(async (text: string): Promise<void> => {
    const mine = (latest.current += 1);
    const tracks = await studioQueue.search(text.trim(), new AbortController().signal).catch(() => null);
    // An older search that answers late does not replace a newer one.
    if (mine === latest.current) setFound(tracks === null ? { status: "failed" } : { status: "ready", tracks });
  }, []);
  useEffect(() => {
    const wait = setTimeout(() => void search(term), term === "" ? 0 : screenTimings().searchPauseMs);
    return () => clearTimeout(wait);
  }, [term, search]);

  return (
    <>
      <div role="search">
        <TextField label="Search the Library" hideLabel placeholder="Search the Library" name="queue-track-search" type="search" value={term} onChange={(e) => setTerm(e.target.value)} />
      </div>
      <p role="status" className="min-w-0 text-caption text-fg-muted empty:hidden">
        {said}
      </p>
      <Results found={found} actions={actions} retry={() => void search(term)} />
    </>
  );
}

/** The Library beside the queue, always in reach: search, then put a song next or at the end. */
export function AddPanel({ onAdd }: { onAdd: (trackId: string, position: "next" | "end") => Promise<boolean> }) {
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async (track: FoundTrack, position: "next" | "end"): Promise<void> => {
    setBusy(true);
    const added = await onAdd(track.id, position);
    setBusy(false);
    setSaid(added ? `Added "${track.title}".` : "That did not work. Try again.");
  };
  return (
    <Panel title="Add music">
      <Search
        said={said}
        actions={(track) => (
          <>
            <IconButton icon="top" label={`Play next: ${nameOf(track)}`} title="Play next" disabled={busy} focusableWhenDisabled onClick={() => void add(track, "next")} />
            <IconButton icon="plus" label={`Add to the end: ${nameOf(track)}`} title="Add to the end" disabled={busy} focusableWhenDisabled onClick={() => void add(track, "end")} />
          </>
        )}
      />
    </Panel>
  );
}

/** The Library beside the decks: search, then load a track on a deck. */
export function LoadPanel({ onLoad }: { onLoad: (deck: "A" | "B", track: FoundTrack & { readonly url: string }) => void }) {
  const [said, setSaid] = useState("");
  return (
    <Panel title="Load music">
      <Search
        said={said}
        actions={(track) =>
          (["A", "B"] as const).map((deck) => (
            <Button
              key={deck}
              aria-label={`Load on deck ${deck}: ${nameOf(track)}`}
              disabled={track.url === null}
              onClick={() => {
                if (track.url === null) return;
                onLoad(deck, { ...track, url: track.url });
                setSaid(`"${track.title}" is on deck ${deck}.`);
              }}
            >
              {deck}
            </Button>
          ))
        }
      />
    </Panel>
  );
}
