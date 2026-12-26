import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { IconButton } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { Cover } from "../../../shared/ui/media";
import { TextField } from "../../../shared/ui/field";
import { SaveBar, Seen } from "../../../shared/ui/save-bar";
import { Notice } from "../../../shared/ui/notice";
import { Switch } from "../../../shared/ui/toggle";
import { CUE_FIELDS, cueProblem, cuesFromTexts, cueText, lengthText, type CueKey } from "../model/cues";
import type { TrackRow } from "../model/libraryApi";
import { editMessage } from "../model/messages";
import { useLibraryAction } from "../model/useLibrary";
import { OffAir } from "./off-air";
import { Preview } from "./preview";
import { ResultNotice } from "../../../shared/ui/result-notice";

const cueTexts = (cues: TrackRow["cues"]): Record<CueKey, string> => ({
  startMs: cueText(cues.startMs),
  introMs: cueText(cues.introMs),
  outroMs: cueText(cues.outroMs),
  endMs: cueText(cues.endMs),
});

/** Everything the boxes hold, as one comparable text. */
const snapshot = (title: string, artist: string, album: string, isJingle: boolean, allowLoopMix: boolean, cues: Record<CueKey, string>) => JSON.stringify([title, artist, album, isJingle, allowLoopMix, cues]);

/** A newer read of the track replaces the boxes, unless something was typed into them. */
function useNewerRead(track: TrackRow, typed: string, kept: string, take: (track: TrackRow, stored: string) => void): void {
  const stored = snapshot(track.title, track.artist, track.album, track.isJingle, track.allowLoopMix, cueTexts(track.cues));
  const latest = useRef({ typed, kept, track, take });
  latest.current = { typed, kept, track, take };
  useEffect(() => {
    const now = latest.current;
    if (now.typed === now.kept && now.kept !== stored) now.take(now.track, stored);
  }, [stored]);
}

type FormProps = { track: TrackRow; maxTagLength: number | undefined; onSaved: () => void; onDirty: (dirty: boolean) => void };

/** What the boxes hold, and what they held when the track was opened or last saved. */
function useBoxes(track: TrackRow, onDirty: (dirty: boolean) => void) {
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [album, setAlbum] = useState(track.album);
  const [isJingle, setIsJingle] = useState(track.isJingle);
  const [allowLoopMix, setAllowLoopMix] = useState(track.allowLoopMix);
  const [cues, setCues] = useState(() => cueTexts(track.cues));
  const typed = snapshot(title, artist, album, isJingle, allowLoopMix, cues);
  const [kept, setKept] = useState(typed);
  useEffect(() => onDirty(typed !== kept), [typed, kept, onDirty]);
  // A pane that is closed holds nothing unsaved, also when another guard was the one that asked.
  useEffect(() => () => onDirty(false), [onDirty]);
  const show = (next: Pick<TrackRow, "title" | "artist" | "album" | "isJingle" | "allowLoopMix">, nextCues: Record<CueKey, string>) => {
    setTitle(next.title);
    setArtist(next.artist);
    setAlbum(next.album);
    setIsJingle(next.isJingle);
    setAllowLoopMix(next.allowLoopMix);
    setCues(nextCues);
  };
  useNewerRead(track, typed, kept, (next, stored) => {
    show(next, cueTexts(next.cues));
    setKept(stored);
  });
  const discard = () => {
    const [keptTitle, keptArtist, keptAlbum, keptJingle, keptLoopMix, keptCues] = JSON.parse(kept) as [string, string, string, boolean, boolean, Record<CueKey, string>];
    show({ title: keptTitle, artist: keptArtist, album: keptAlbum, isJingle: keptJingle, allowLoopMix: keptLoopMix }, keptCues);
  };
  return { dirty: typed !== kept, discard, title, setTitle, artist, setArtist, album, setAlbum, isJingle, setIsJingle, allowLoopMix, setAllowLoopMix, cues, setCues, keep: () => setKept(typed) };
}

type TagProps = { boxes: ReturnType<typeof useBoxes>; maxTagLength: number | undefined; titleError: string | undefined };

function TagFields({ boxes, maxTagLength, titleError }: TagProps) {
  const limit = maxTagLength === undefined ? {} : { maxLength: maxTagLength };
  return (
    <>
      <TextField label="Title" name="title" required {...limit} value={boxes.title} onChange={(e) => boxes.setTitle(e.target.value)} {...(titleError === undefined ? {} : { error: titleError })} />
      <TextField label="Artist" name="artist" {...limit} value={boxes.artist} onChange={(e) => boxes.setArtist(e.target.value)} />
      <TextField label="Album" name="album" {...limit} value={boxes.album} onChange={(e) => boxes.setAlbum(e.target.value)} />
    </>
  );
}

function Form({ track, maxTagLength, onSaved, onDirty }: FormProps) {
  const action = useLibraryAction();
  const boxes = useBoxes(track, onDirty);
  const { title, artist, album, isJingle, setIsJingle, allowLoopMix, setAllowLoopMix, cues, setCues, keep } = boxes;
  // How many times Save was pressed, so that the same complaint is brought into view again.
  const [tries, setTries] = useState(0);
  const tried = tries > 0;
  const titleError = title.trim() === "" ? "Give the track a title." : undefined;
  const cueError = cueProblem(cues, track.durationMs) ?? undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTries(tries + 1);
    // The title is at the head of the pane, which may be scrolled away from the button that was pressed.
    if (titleError !== undefined) (event.currentTarget as HTMLFormElement).querySelector<HTMLInputElement>('[name="title"]')?.focus();
    if (titleError !== undefined || cueError !== undefined) return;
    void action
      .run("/api/admin/library/edit", { id: track.id, title, artist, album, cues: cuesFromTexts(cues), isJingle, allowLoopMix })
      .then((result) => {
        if (result?.kind !== "ok") return;
        keep();
        onSaved();
      });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4">
      <TagFields boxes={boxes} maxTagLength={maxTagLength} titleError={tried ? titleError : undefined} />
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-1 text-caption font-semibold text-fg">Cue points</legend>
        <p className="text-caption text-fg-muted">The track is {lengthText(track.durationMs)} long. Leave a box empty to use the automatic point.</p>
        <div className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-2">
          {CUE_FIELDS.map(({ key, label }) => (
            <TextField key={key} label={label} name={key} inputMode="decimal" autoComplete="off" value={cues[key]} onChange={(e) => setCues({ ...cues, [key]: e.target.value })} />
          ))}
        </div>
        {tried && cueError !== undefined ? <Seen key={tries}><Notice tone="error">{cueError}</Notice></Seen> : null}
      </fieldset>
      <Switch label="Jingle" checked={isJingle} onCheckedChange={setIsJingle} />
      <Switch label="Allow loop mix" checked={allowLoopMix} onCheckedChange={setAllowLoopMix} />
      {action.outcome === null ? null : <Seen>{action.outcome.kind === "ok" ? <ResultNotice result="saved" /> : <Notice tone="error">{editMessage(action.outcome)}</Notice>}</Seen>}
      <SaveBar
        guarded
        dirty={boxes.dirty}
        saving={action.pending}
        result={null}
        onDiscard={() => {
          setTries(0);
          boxes.discard();
        }}
      />
    </form>
  );
}

type PaneProps = Omit<FormProps, "track"> & {
  track: TrackRow | null;
  onClose: () => void;
  below?: (trackId: string) => ReactNode;
  /** A switched-on module puts off-air tracks back itself. */
  putBackElsewhere: boolean;
};

/**
 * "Edit track" (ux-spec 5.2) as the list's detail column. It is rebuilt for each track, so nothing typed leaks
 * between tracks. With no track open the list has the whole width.
 */
export function EditTrackPane({ track, maxTagLength, onClose, onSaved, onDirty, below, putBackElsewhere }: PaneProps) {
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
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <Cover url={track.coverUrl} size="hero" />
              <div className="flex min-w-0 flex-1 basis-32 flex-col">
                <span className="text-title font-semibold break-anywhere">{track.title}</span>
                <span className="break-anywhere text-fg-muted">{track.artist}</span>
                <span className="text-caption text-fg-muted tabular-nums">{lengthText(track.durationMs)}</span>
              </div>
            </div>
            <Preview trackId={track.id} title={track.title} />
            {track.playlists.length === 0 ? null : <p className="text-caption break-anywhere text-fg-muted">In {track.playlists.join(", ")}</p>}
            <OffAir
              trackId={track.id}
              blocked={track.blocked === true}
              elsewhere={putBackElsewhere}
              onDone={() => {
                // The button is gone, so focus goes back to the head of the panel.
                head.current?.focus();
                onSaved();
              }}
            />
            {track.inShow ? <Notice tone="info">A scheduled show plays a playlist with this track.</Notice> : null}
            <Form key={track.id} track={track} maxTagLength={maxTagLength} onSaved={onSaved} onDirty={onDirty} />
            {below?.(track.id)}
          </div>
        </div>
      )}
    </section>
  );
}
