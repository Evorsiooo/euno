import { useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { Switch } from "../../../shared/ui/toggle";
import { CUE_FIELDS, cueProblem, cuesFromTexts, cueText, lengthText, type CueKey } from "../model/cues";
import type { TrackRow } from "../model/libraryApi";
import { editMessage } from "../model/messages";
import { useLibraryAction } from "../model/useLibrary";

function Form({ track, onSaved }: { track: TrackRow; onSaved: () => void }) {
  const action = useLibraryAction();
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [album, setAlbum] = useState(track.album);
  const [isJingle, setIsJingle] = useState(track.isJingle);
  const [allowLoopMix, setAllowLoopMix] = useState(track.allowLoopMix);
  const [cues, setCues] = useState<Record<CueKey, string>>({
    startMs: cueText(track.cues.startMs),
    introMs: cueText(track.cues.introMs),
    outroMs: cueText(track.cues.outroMs),
    endMs: cueText(track.cues.endMs),
  });
  const [tried, setTried] = useState(false);
  const titleError = title.trim() === "" ? "Give the track a title." : undefined;
  const cueError = cueProblem(cues, track.durationMs) ?? undefined;
  const saved = action.outcome?.kind === "ok";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (titleError !== undefined || cueError !== undefined) return;
    void action
      .run("/api/admin/library/edit", { id: track.id, title, artist, album, cues: cuesFromTexts(cues), isJingle, allowLoopMix })
      .then((result) => {
        if (result?.kind === "ok") onSaved();
      });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4">
      <TextField label="Title" name="title" required value={title} onChange={(e) => setTitle(e.target.value)} {...(tried && titleError !== undefined ? { error: titleError } : {})} />
      <TextField label="Artist" name="artist" value={artist} onChange={(e) => setArtist(e.target.value)} />
      <TextField label="Album" name="album" value={album} onChange={(e) => setAlbum(e.target.value)} />
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-1 text-caption font-semibold text-fg">Cue points</legend>
        <p className="text-caption text-fg-muted">The track is {lengthText(track.durationMs)} long. Leave a box empty to use the automatic point.</p>
        <div className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-2">
          {CUE_FIELDS.map(({ key, label }) => (
            <TextField key={key} label={label} name={key} inputMode="decimal" autoComplete="off" value={cues[key]} onChange={(e) => setCues({ ...cues, [key]: e.target.value })} />
          ))}
        </div>
        {tried && cueError !== undefined ? <Notice tone="error">{cueError}</Notice> : null}
      </fieldset>
      <Switch label="Jingle" checked={isJingle} onCheckedChange={setIsJingle} />
      <Switch label="Allow loop mix" checked={allowLoopMix} onCheckedChange={setAllowLoopMix} />
      {action.outcome === null ? null : action.outcome.kind === "ok" ? <Notice tone="synced">Changes saved.</Notice> : <Notice tone="error">{editMessage(action.outcome)}</Notice>}
      <Button type="submit" variant="primary" disabled={action.pending} focusableWhenDisabled>
        {action.pending ? "Saving changes" : saved ? "Save again" : "Save changes"}
      </Button>
    </form>
  );
}

/** "Edit track" (ux-spec 5.2). The form is rebuilt for each track, so nothing typed leaks between tracks. */
export function EditTrackDialog({ track, onClose, onSaved }: { track: TrackRow | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={track !== null} onOpenChange={(open) => !open && onClose()} title="Edit track" closeLabel="Close">
      {track === null ? null : <Form key={track.id} track={track} onSaved={onSaved} />}
    </Dialog>
  );
}
