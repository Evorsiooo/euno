import { useEffect, useState, type FormEvent } from "react";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import { ResultNotice, type SaveResult } from "../../../app/shared/ui/result-notice";
import { Checkbox } from "../../../app/shared/ui/toggle";
import { useUnsavedForm } from "../../../app/shared/ui/unsaved";

type Playlist = { readonly id: string; readonly name: string; readonly open: boolean };

const isPlaylist = (value: unknown): value is Playlist => typeof field(value, "id") === "string" && typeof field(value, "name") === "string" && typeof field(value, "open") === "boolean";

const PATH = "/api/modules/requests/playlists";

function Choices({ initial }: { initial: readonly Playlist[] }) {
  const [open, setOpen] = useState(() => new Set(initial.filter((p) => p.open).map((p) => p.id)));
  const [saved, setSaved] = useState(() => new Set(open));
  const dirty = open.size !== saved.size || [...open].some((id) => !saved.has(id));
  useUnsavedForm(dirty);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>(null);
  const change = (id: string, on: boolean) => {
    setResult(null);
    setOpen((current) => new Set(on ? [...current, id] : [...current].filter((other) => other !== id)));
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setResult(null);
    const sent = new Set(open);
    sessionFetch(PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ open: [...open] }), credentials: "same-origin" })
      .then((response) => {
        if (response.ok) setSaved(sent);
        setResult(response.ok ? "saved" : "failed");
      })
      .catch(() => setResult("failed"))
      .finally(() => setSaving(false));
  };
  return (
    <form onSubmit={save} aria-label="Playlists open to requests" className="flex min-w-0 flex-col gap-1">
      {initial.map((playlist) => (
        <Checkbox key={playlist.id} label={playlist.name} checked={open.has(playlist.id)} onCheckedChange={(on) => change(playlist.id, on)} />
      ))}
      <Button type="submit" className="self-start" disabled={saving || !dirty} focusableWhenDisabled>
        Save playlists
      </Button>
      <ResultNotice result={result} />
    </form>
  );
}

/** Which playlists listeners can ask from (the Modules page). None until the admin picks. */
export function OpenPlaylists() {
  const [list, setList] = useState<readonly Playlist[] | "loading" | "error">("loading");
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setList("loading");
    sessionFetch(PATH, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = response.status === 200 ? await response.json() : null;
        const playlists = field(body, "playlists");
        setList(Array.isArray(playlists) ? playlists.filter(isPlaylist) : "error");
      })
      .catch(() => {
        if (!controller.signal.aborted) setList("error");
      });
    return () => controller.abort();
  }, [round]);
  if (list === "loading") return <Skeleton className="h-touch w-full" />;
  if (list === "error") {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <p className="text-fg-muted">Could not load the playlists.</p>
        <Button onClick={() => setRound((n) => n + 1)}>Try again</Button>
      </div>
    );
  }
  if (list.length === 0) return <p className="text-fg-muted">There are no playlists yet. Make one in the Library.</p>;
  return <Choices initial={list} />;
}
