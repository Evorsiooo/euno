import { useEffect, useState, type FormEvent } from "react";
import { Button, IconButton } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { useLeaveGuard } from "../../../shared/ui/use-leave-guard";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { SaveBar } from "../../../shared/ui/save-bar";
import { SelectField } from "../../../shared/ui/select";
import { Switch } from "../../../shared/ui/toggle";
import { PaneHead } from "../../../shared/ui/list-detail";
import { bodyOf, failureText, formOf, formProblem, hasInterval, MODES, NEW_FORM, sameForm, type Limits, type Outcome, type PlaylistForm, type PlaylistMode, type PlaylistRow } from "../model/playlistsApi";
import { useChange } from "../model/usePlaylists";
import { HoursFields } from "./hours-fields";
import { LeaveDialog } from "../../../shared/ui/leave-dialog";
import { PlaylistTracks } from "./playlist-tracks";

type Message = { readonly tone: "synced" | "error"; readonly text: string } | null;

type SetField = <K extends keyof PlaylistForm>(key: K, value: PlaylistForm[K]) => void;

type FieldProps = { form: PlaylistForm; problem: ReturnType<typeof formProblem>; onChange: SetField };

/** The number only the "once per X" modes have, and the weight only General rotation has. */
function NumberFields({ form, problem, onChange: set }: FieldProps) {
  const interval = form.mode === "once_per_x_songs" ? "songs" : "minutes";
  return (
    <>
      {hasInterval(form.mode) ? (
        <TextField label={`Play one every X ${interval}`} name="playlist-interval" inputMode="numeric" value={form.interval} onChange={(e) => set("interval", e.target.value)} {...(problem?.field === "interval" ? { error: problem.text } : {})} />
      ) : null}
      {form.mode === "general" ? (
        <TextField label="Weight" name="playlist-weight" inputMode="numeric" value={form.weight} onChange={(e) => set("weight", e.target.value)} hint="A playlist with weight 2 is chosen twice as often as one with weight 1." {...(problem?.field === "weight" ? { error: problem.text } : {})} />
      ) : null}
    </>
  );
}

/** The fallback cannot be limited to certain times. */
function WhenItPlays({ form, limits, problem, onChange: set }: FieldProps & { limits: Limits }) {
  if (form.mode === "fallback") return null;
  return <HoursFields form={form.hours} maxWindows={limits.maxPlayWindows} problem={problem?.field === "hours" ? problem.text : null} onChange={(hours) => set("hours", hours)} />;
}

function DetailFields({ form, limits, problem, onChange: set }: { form: PlaylistForm; limits: Limits; problem: ReturnType<typeof formProblem>; onChange: SetField }) {
  return (
    <>
      <TextField label="Name" name="playlist-name" required maxLength={limits.maxNameLength} value={form.name} onChange={(e) => set("name", e.target.value)} {...(problem?.field === "name" ? { error: problem.text } : {})} />
      <SelectField label="How it plays" name="playlist-mode" options={MODES} value={form.mode} onChange={(e) => set("mode", e.target.value as PlaylistMode)} hint={form.mode === "fallback" ? "Plays whenever nothing else would, so the station never goes silent. Only one playlist can be the fallback." : undefined} />
      <NumberFields form={form} problem={problem} onChange={set} />
      <Switch label="Do not show these tracks in Now playing or History" checked={form.jingleMode} onCheckedChange={(checked) => set("jingleMode", checked)} />
      {form.mode === "fallback" ? null : <Switch label="Playlist is on" checked={form.enabled} onCheckedChange={(checked) => set("enabled", checked)} />}
      <WhenItPlays form={form} limits={limits} problem={problem} onChange={set} />
    </>
  );
}

type EditorProps = {
  playlist: PlaylistRow | null;
  /** This playlist was saved for the first time a moment ago. */
  justCreated: boolean;
  limits: Limits;
  atLimit: boolean;
  onChanged: () => void;
  onOpen: (id: string) => void;
  /** Back to the list, which asks first when something is unsaved. */
  onBack: () => void;
  /** The playlist no longer exists. */
  onGone: () => void;
};

/** The picked playlist (ux-spec 5.3): its details, then its tracks. A new playlist gets its tracks section once it is saved. */
export function PlaylistEditor({ playlist, justCreated, limits, atLimit, onChanged, onOpen, onBack, onGone }: EditorProps) {
  const saved = playlist === null ? NEW_FORM : formOf(playlist);
  const [form, setForm] = useState<PlaylistForm>(saved);
  const [tried, setTried] = useState(false);
  const [message, setMessage] = useState<Message>(justCreated ? { tone: "synced", text: "Saved." } : null);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const { pending, run } = useChange();
  const dirty = !sameForm(form, saved);
  const problem = tried ? formProblem(form, limits) : null;

  // A saved change arrives as a new `playlist`; the form follows it so "unsaved" means "different from what is saved".
  const savedKey = JSON.stringify(saved);
  useEffect(() => setForm(JSON.parse(savedKey) as PlaylistForm), [savedKey]);
  useLeaveGuard(dirty, (leave) => setLeaving(() => leave));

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
      onGone();
    });
  };

  return (
    <>
      <PaneHead>
        <IconButton icon="back" label="Back to playlists" className="wide:hidden" onClick={onBack} />
        <h2 className="min-w-0 text-body font-semibold break-anywhere">{playlist === null ? "New playlist" : playlist.name}</h2>
        <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {playlist === null ? null : (
            <ConfirmDialog
              trigger={<Button variant="danger" aria-label="Delete playlist">Delete</Button>}
              title={`Delete "${playlist.name}"?`}
              description="Tracks stay in the Library."
              confirmLabel="Delete playlist"
              cancelLabel="Keep playlist"
              onConfirm={remove}
            />
          )}
        </span>
        {/* In the head of the pane, so it is seen however far the page is scrolled. */}
        {message === null ? null : (
          <Notice tone={message.tone} className="basis-full">
            {message.text}
          </Notice>
        )}
      </PaneHead>
      {/* The settings and the tracks side by side where there is room, so neither sits under a list that grows. */}
      <div className="grid w-full min-w-0 shrink-0 grid-cols-1 items-start gap-x-12 gap-y-6 p-3 tablet:p-5 desktop:grid-cols-2">
        <LeaveDialog open={leaving !== null} onStay={() => setLeaving(null)} onLeave={() => {
          // The editor may stay (a phone goes back to the list beside it), so the typing is dropped here.
          setForm(saved);
          setLeaving(null);
          leaving?.();
        }} />
        <form id="playlist-details" onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4" aria-label="Playlist details">
          <DetailFields form={form} limits={limits} problem={problem} onChange={set} />
          {/* A new playlist is unsaved from the start. */}
          <SaveBar
            guarded
            dirty={dirty || playlist === null}
            saving={pending}
            result={null}
            onDiscard={() => {
              setForm(saved);
              setTried(false);
              setMessage(null);
            }}
          />
        </form>
        {playlist === null ? null : <PlaylistTracks playlist={playlist} limits={limits} onChanged={onChanged} />}
      </div>
    </>
  );
}
