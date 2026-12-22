import { useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Icon } from "../../../shared/ui/icons";
import { ListDetail, ListItem } from "../../../shared/ui/list-detail";
import { Skeleton } from "../../../shared/ui/loading";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { modeText, type PlaylistRow } from "../model/playlistsApi";
import { usePlaylistList } from "../model/usePlaylists";
import { PlaylistEditor } from "./playlist-editor";

const tracksText = (count: number) => (count === 1 ? "1 track" : `${count} tracks`);
const metaText = (playlist: PlaylistRow) => [playlist.enabled ? null : "Off", modeText(playlist), tracksText(playlist.trackCount)].filter(Boolean).join(" · ");

type ListProps = { playlists: readonly PlaylistRow[]; selected: string | null; onPick: (id: string) => void };

function List({ playlists, selected, onPick }: ListProps) {
  return (
    <>
      <ListItem lead={<Icon name="plus" />} title="New playlist" selected={selected === "new"} onClick={() => onPick("new")} />
      {playlists.length === 0 ? (
        <div className="flex min-w-0 flex-col gap-1 p-4">
          <p className="font-semibold">No playlists yet</p>
          <p className="break-anywhere text-fg-muted">Make one to choose what plays between shows.</p>
        </div>
      ) : (
        playlists.map((playlist) => (
          <ListItem key={playlist.id} lead={<Icon name="music" />} title={playlist.name} meta={metaText(playlist)} selected={selected === playlist.id} onClick={() => onPick(playlist.id)} />
        ))
      )}
    </>
  );
}

type ScreenProps = {
  /** The query part of the address: `?playlist=` names the open one, or "new". */
  search: string;
  onNavigate: (address: string, options?: { readonly keepScroll?: boolean; readonly force?: boolean }) => void;
};

const addressOf = (id: string | null) => (id === null ? "/admin/playlists" : `/admin/playlists?playlist=${encodeURIComponent(id)}`);

/** The Admin "Playlists" screen (ux-spec 5.3): the playlists on the left, the one picked beside them. */
export function PlaylistsScreen({ search, onNavigate }: ScreenProps) {
  const { state, reload } = usePlaylistList();
  // `null` is nothing picked: a narrow window shows the list, a wide one the first playlist. "new" is an empty editor.
  const open = new URLSearchParams(search).get("playlist");
  // A playlist just created opens once the list has read it back, so the editor never flashes another one in between.
  const [created, setCreated] = useState<string | null>(null);
  // The playlist that opened by itself stays put when a rename moves it down the list.
  const [held, setHeld] = useState<string | null>(null);
  // The one just created, so its "Saved." survives the editor being rebuilt for it.
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (created !== null && state.status === "ready" && state.playlists.some((p) => p.id === created)) {
      onNavigate(addressOf(created), { keepScroll: true, force: true });
      setFresh(created);
      setCreated(null);
    }
  }, [created, state, onNavigate]);

  // Unsaved details are asked about by the editor, which holds every move away until then.
  const pick = (to: string | null) => {
    setFresh(null);
    onNavigate(addressOf(to), { keepScroll: true });
  };

  const playlists = state.status === "ready" ? state.playlists : [];
  const known = (id: string | null) => id === "new" || playlists.some((p) => p.id === id);
  const shown = known(open) ? open : playlists.some((p) => p.id === held) ? held : (playlists[0]?.id ?? null);
  useEffect(() => {
    if (shown !== null && shown !== "new") setHeld(shown);
  }, [shown]);
  const picked = state.status === "ready" ? (state.playlists.find((p) => p.id === shown) ?? null) : null;

  return (
    <div className="flex min-w-0 flex-1 flex-col wide:h-under-onair wide:flex-none">
      <TopBar title="Playlists" />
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
      ) : (
        <ListDetail label="All playlists" detailOpen={known(open)} list={<List playlists={state.playlists} selected={shown} onPick={pick} />}>
          {shown === "new" || picked !== null ? (
            <PlaylistEditor
              key={shown}
              playlist={picked}
              justCreated={shown === fresh}
              limits={state.limits}
              atLimit={state.playlists.length >= state.limits.maxPlaylists}
              onChanged={reload}
              onOpen={(id) => {
                setCreated(id);
              }}
              onBack={() => pick(null)}
              onGone={() => onNavigate(addressOf(null), { force: true })}
            />
          ) : (
            <p className="m-auto max-w-full p-6 text-center break-anywhere text-fg-muted">Make a playlist to see it here.</p>
          )}
        </ListDetail>
      )}
    </div>
  );
}
