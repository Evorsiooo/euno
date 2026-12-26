import { ShowMore } from "../../../app/shared/ui/show-more";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { withBotCheck } from "../../../app/entities/bot-check/botCheck";
import { field } from "../../../app/entities/session/json";
import { timedFetch } from "../../../app/entities/session/timedFetch";
import { Button } from "../../../app/shared/ui/button";
import { Dialog } from "../../../app/shared/ui/dialog";
import { TextField } from "../../../app/shared/ui/field";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { Cover } from "../../../app/shared/ui/media";
import { Notice } from "../../../app/shared/ui/notice";
import { sent, tryAgain } from "../model/words";
import { EmptyState, ErrorState } from "../../../app/shared/ui/states";

type Song = { readonly id: string; readonly title: string; readonly artist: string; readonly coverUrl: string | null };
type Said = { readonly tone: "synced" | "warn"; readonly words: string } | null;
type List = { readonly status: "loading" | "error" | "ready"; readonly songs: readonly Song[]; readonly more: boolean };

const isSong = (value: unknown): value is Song => typeof field(value, "id") === "string" && typeof field(value, "title") === "string" && typeof field(value, "artist") === "string";

/** The songs for one search, a page at a time. A newer search cancels the older one. */
function useSongs(query: string) {
  const [list, setList] = useState<List>({ status: "loading", songs: [], more: false });
  const running = useRef<AbortController | null>(null);
  const load = useCallback(
    (shown: readonly Song[]) => {
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      setList({ status: "loading", songs: shown, more: false });
      const after = shown.at(-1)?.id;
      const params = new URLSearchParams({ q: query, ...(after === undefined ? {} : { after }) });
      timedFetch(`/api/modules/requests/songs?${params.toString()}`, { credentials: "omit", signal: controller.signal })
        .then(async (response) => {
          const body: unknown = response.status === 200 ? await response.json() : null;
          const songs = field(body, "songs");
          if (controller.signal.aborted) return;
          if (!Array.isArray(songs)) return setList({ status: "error", songs: shown, more: false });
          setList({ status: "ready", songs: [...shown, ...songs.filter(isSong)], more: field(body, "more") === true });
        })
        .catch(() => {
          if (!controller.signal.aborted) setList({ status: "error", songs: shown, more: false });
        });
    },
    [query],
  );
  useEffect(() => {
    load([]);
    return () => running.current?.abort();
  }, [load]);
  return { list, load };
}

async function ask(trackId: string, signal: AbortSignal): Promise<Said> {
  try {
    const response = await withBotCheck(
      (headers) => timedFetch("/api/modules/requests/request", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ trackId }), signal }),
      signal,
    );
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return { tone: "synced", words: sent(field(body, "queued") === true) };
    return { tone: "warn", words: response.status === 429 ? tryAgain(field(body, "retryAfterSeconds")) : "Could not send your request. Try again." };
  } catch {
    return { tone: "warn", words: "Could not send your request. Try again." };
  }
}

function Rows({ songs, busy, onAsk }: { songs: readonly Song[]; busy: string | null; onAsk: (id: string) => void }) {
  return (
    <ul aria-label="Songs" className="flex min-w-0 flex-col">
      {songs.map((song) => (
        <li key={song.id} className="flex min-w-0 items-center gap-3 border-b border-line py-2">
          <Cover url={song.coverUrl} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="min-w-0 font-semibold break-anywhere">{song.title}</span>
            <span className="min-w-0 text-caption break-anywhere text-fg-muted">{song.artist}</span>
          </span>
          <Button className="shrink-0" aria-label={`Request ${song.title}`} disabled={busy !== null} onClick={() => onAsk(song.id)}>
            {busy === song.id ? "Sending" : "Request"}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function SongList() {
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const { list, load } = useSongs(query);
  // Closing the panel stops a request still being checked, and takes its check box away.
  const leaving = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, []);
  const search = (event: FormEvent) => {
    event.preventDefault();
    setSaid(null);
    if (typed === query) load([]);
    else setQuery(typed);
  };
  const press = (id: string): void => {
    setBusy(id);
    setSaid(null);
    void ask(id, leaving.current.signal).then((answer) => {
      setBusy(null);
      setSaid(answer);
    });
  };
  return (
    <>
      <form onSubmit={search} role="search" className="flex min-w-0 items-end gap-2">
        <TextField label="Search songs" type="search" value={typed} maxLength={100} onChange={(event) => setTyped(event.target.value)} className="flex-1" />
        <Button type="submit">Search</Button>
      </form>
      {/* Stays at the top of the panel while the list scrolls, so the answer is seen next to the song that was asked for. */}
      <div className="sticky top-0 bg-canvas empty:hidden">{said === null ? null : <Notice tone={said.tone}>{said.words}</Notice>}</div>
      <Rows songs={list.songs} busy={busy} onAsk={press} />
      {list.status === "loading" ? <LoadingRows label="Loading songs" rows={1} /> : null}
      {list.status === "ready" && list.songs.length === 0 ? <EmptyState compact title="No songs match." /> : null}
      {list.status === "error" ? (
        <ErrorState compact title="Could not load the songs" action={<Button onClick={() => load(list.songs)}>Try again</Button>} />
      ) : null}
      {list.more ? (
        <ShowMore busy={list.status === "loading"} onClick={() => load(list.songs)} className="self-start" />
      ) : null}
    </>
  );
}

/** Home's "Request a song". Shown only while some playlist is open to requests. */
export function AskForSong() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    timedFetch("/api/modules/requests/open", { credentials: "omit", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = response.status === 200 ? await response.json() : null;
        setOpen(field(body, "open") === true);
      })
      // Home stays whole without this block.
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  if (!open) return <span data-module-empty hidden />;
  return (
    <Dialog trigger={<Button className="self-start">Request a song</Button>} title="Request a song" closeLabel="Close">
      <SongList />
    </Dialog>
  );
}
