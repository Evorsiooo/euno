import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, IconButton } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { Cover } from "../../../shared/ui/media";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { Switch } from "../../../shared/ui/toggle";
import { CUE_FIELDS, cueProblem, cuesFromTexts, cueText, lengthText, type CueKey } from "../model/cues";
import type { TrackRow } from "../model/libraryApi";
import { editMessage } from "../model/messages";
import { useLibraryAction } from "../model/useLibrary";
import { Preview } from "./preview";

function Form({ track, onSaved, onDirty }: { track: TrackRow; onSaved: () => void; onDirty: (dirty: boolean) => void }) {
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
  const typed = JSON.stringify([title, artist, album, isJingle, allowLoopMix, cues]);
  // What the boxes held when the track was opened or last saved.
  const [kept, setKept] = useState(typed);
  useEffect(() => onDirty(typed !== kept), [typed, kept, onDirty]);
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
        if (result?.kind !== "ok") return;
        setKept(typed);
        onSaved();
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
      <Button type="submit" variant="strong" className="self-start" disabled={action.pending} focusableWhenDisabled>
        {action.pending ? "Saving changes" : saved ? "Save again" : "Save changes"}
      </Button>
    </form>
  );
}

/**
 * "Edit track" (ux-spec 5.2) as the list's detail column. It is rebuilt for each track, so nothing typed leaks
 * between tracks. With no track open the list has the whole width.
 */
export function EditTrackPane({ track, onClose, onSaved, onDirty }: { track: TrackRow | null; onClose: () => void; onSaved: () => void; onDirty: (dirty: boolean) => void }) {
  const head = useRef<HTMLDivElement>(null);
  const id = track?.id;
  useEffect(() => {
    if (id !== undefined) head.current?.focus();
  }, [id]);
  return (
    <section
      aria-label="Edit track"
      onKeyDown={(event) => event.key === "Escape" && track !== null && onClose()}
      className={cx("min-w-0 flex-col border-l border-line bg-canvas desktop:w-pane desktop:shrink-0", track === null ? "hidden" : "flex flex-1 desktop:flex-none")}
    >
      {track === null ? null : (
        <div className="min-w-0 desktop:sticky desktop:top-below-bar desktop:max-h-dvh desktop:overflow-y-auto desktop:pb-14">
          <div ref={head} tabIndex={-1} className="flex min-h-bar items-center gap-2 border-b border-line pr-3 pl-5 outline-none">
            <h2 className="min-w-0 flex-1 text-title font-semibold">Edit track</h2>
            <IconButton label="Close" icon="close" onClick={onClose} />
          </div>
          <div key={track.id} className="flex min-w-0 flex-col gap-4 p-3 tablet:p-5">
            <div className="flex min-w-0 items-center gap-3">
              <Cover url={track.coverUrl} size="hero" />
              <div className="flex min-w-0 flex-col">
                <span className="text-title font-semibold break-anywhere">{track.title}</span>
                <span className="break-anywhere text-fg-muted">{track.artist}</span>
                <span className="text-caption text-fg-muted tabular-nums">{lengthText(track.durationMs)}</span>
              </div>
            </div>
            <Preview trackId={track.id} title={track.title} />
            <Form key={track.id} track={track} onSaved={onSaved} onDirty={onDirty} />
          </div>
        </div>
      )}
    </section>
  );
}
