import { useEffect, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { SelectField } from "../../../shared/ui/select";
import { Switch } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { bodyOf, failureText, formOf, formProblem, hasInterval, MODES, NEW_FORM, sameForm, type Limits, type Outcome, type PlaylistForm, type PlaylistMode, type PlaylistRow } from "../model/playlistsApi";
import { useChange } from "../model/usePlaylists";
import { PlaylistTracks } from "./playlist-tracks";

type Message = { readonly tone: "synced" | "error"; readonly text: string } | null;

function LeaveDialog({ open, onStay, onLeave }: { open: boolean; onStay: () => void; onLeave: () => void }) {
  if (!open) return null;
  // The confirm dialog opens from its own button; this one button is the only way to reach it.
  return (
    <Notice tone="warn" title="Leave without saving?">
      <div className="flex flex-wrap gap-3 pt-2">
        <Button variant="secondary" onClick={onStay} autoFocus>
          Keep editing
        </Button>
        <Button variant="danger" onClick={onLeave}>
          Leave without saving
        </Button>
      </div>
    </Notice>
  );
}

type SetField = <K extends keyof PlaylistForm>(key: K, value: PlaylistForm[K]) => void;

function DetailFields({ form, limits, problem, onChange: set }: { form: PlaylistForm; limits: Limits; problem: ReturnType<typeof formProblem>; onChange: SetField }) {
  const interval = form.mode === "once_per_x_songs" ? "songs" : "minutes";
  return (
    <>
      <TextField label="Name" name="playlist-name" required maxLength={limits.maxNameLength} value={form.name} onChange={(e) => set("name", e.target.value)} {...(problem?.field === "name" ? { error: problem.text } : {})} />
      <SelectField label="How it plays" name="playlist-mode" options={MODES} value={form.mode} onChange={(e) => set("mode", e.target.value as PlaylistMode)} hint={form.mode === "fallback" ? "Plays whenever nothing else would, so the station never goes silent. Only one playlist can be the fallback." : undefined} />
      {hasInterval(form.mode) ? (
        <TextField label={`Play one every X ${interval}`} name="playlist-interval" inputMode="numeric" value={form.interval} onChange={(e) => set("interval", e.target.value)} {...(problem?.field === "interval" ? { error: problem.text } : {})} />
      ) : null}
      {form.mode === "general" ? (
        <TextField label="Weight" name="playlist-weight" inputMode="numeric" value={form.weight} onChange={(e) => set("weight", e.target.value)} hint="A playlist with weight 2 is chosen twice as often as one with weight 1." {...(problem?.field === "weight" ? { error: problem.text } : {})} />
      ) : null}
      <Switch label="Do not show these tracks in Now playing or History" checked={form.jingleMode} onCheckedChange={(checked) => set("jingleMode", checked)} />
      {form.mode === "fallback" ? null : <Switch label="Playlist is on" checked={form.enabled} onCheckedChange={(checked) => set("enabled", checked)} />}
    </>
  );
}

/** The playlist page (ux-spec 5.3): its details, then its tracks. A new playlist gets its tracks section once it is saved. */
export function PlaylistEditor({ playlist, limits, atLimit, onChanged, onOpen, onBack }: { playlist: PlaylistRow | null; limits: Limits; atLimit: boolean; onChanged: () => void; onOpen: (id: string) => void; onBack: () => void }) {
  const saved = playlist === null ? NEW_FORM : formOf(playlist);
  const [form, setForm] = useState<PlaylistForm>(saved);
  const [tried, setTried] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [leaving, setLeaving] = useState(false);
  const { pending, run } = useChange();
  const dirty = !sameForm(form, saved);
  const problem = tried ? formProblem(form, limits) : null;

  // A saved change arrives as a new `playlist`; the form follows it so "unsaved" means "different from what is saved".
  const savedKey = JSON.stringify(saved);
  useEffect(() => setForm(JSON.parse(savedKey) as PlaylistForm), [savedKey]);
  useEffect(() => {
    if (!dirty) return undefined;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  const set = <K extends keyof PlaylistForm>(key: K, value: PlaylistForm[K]) => setForm({ ...form, [key]: value });
  const fail = (outcome: Exclude<Outcome, "ok">) => setMessage({ tone: "error", text: failureText(outcome) });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    setMessage(null);
    if (formProblem(form, limits) !== null) return;
    if (playlist === null && atLimit) return fail("limit");
    void run("/api/admin/playlists/save", bodyOf(form, playlist?.id ?? null, playlist?.weight ?? 1)).then((result) => {
      if (result === null) return;
      if (result.outcome !== "ok") return fail(result.outcome);
      const id = (result.body as { id?: unknown } | null)?.id;
      setMessage({ tone: "synced", text: "Saved." });
      onChanged();
      if (playlist === null && typeof id === "string") onOpen(id);
    });
  };

  const remove = () => {
    if (playlist === null) return;
    void run("/api/admin/playlists/delete", { id: playlist.id }).then((result) => {
      if (result === null) return;
      if (result.outcome !== "ok" && result.outcome !== "not_found") return fail(result.outcome);
      onChanged();
      onBack();
    });
  };

  const back = () => (dirty ? setLeaving(true) : onBack());
  return (
    <>
      <TopBar
        title={playlist === null ? "New playlist" : playlist.name}
        end={
          <Button variant="secondary" onClick={back}>
            Back to playlists
          </Button>
        }
      />
      <div className="flex min-w-0 flex-col gap-6 p-4 tablet:p-6">
        <LeaveDialog open={leaving} onStay={() => setLeaving(false)} onLeave={onBack} />
        <form onSubmit={submit} noValidate className="flex max-w-dialog min-w-0 flex-col gap-4" aria-label="Playlist details">
          <DetailFields form={form} limits={limits} problem={problem} onChange={set} />
          {message === null ? null : <Notice tone={message.tone}>{message.text}</Notice>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary" disabled={pending} focusableWhenDisabled>
              {pending ? "Saving" : "Save changes"}
            </Button>
            {playlist === null ? null : (
              <ConfirmDialog
                trigger={<Button variant="danger">Delete playlist</Button>}
                title={`Delete "${playlist.name}"?`}
                description="Tracks stay in the Library."
                confirmLabel="Delete playlist"
                cancelLabel="Keep playlist"
                onConfirm={remove}
              />
            )}
          </div>
        </form>
        {playlist === null ? null : <PlaylistTracks playlist={playlist} limits={limits} onChanged={onChanged} />}
      </div>
    </>
  );
}
