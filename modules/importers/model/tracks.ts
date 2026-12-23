import { field } from "../../../app/entities/session/json";
import { ok, rowsOf, type Send } from "./api";
import { SourceError, type SourceFile } from "./source";

/** One song across: download it, add it the way Add tracks does, then copy what AzuraCast knew about it. */

/** Adds one audio file the way the Library does (given by the screen that shows this module). */
export type AddTrack = (file: File, signal: AbortSignal) => Promise<{ readonly trackId: string; readonly added: boolean } | { readonly failed: string }>;

export interface TrackDeps {
  readonly download: (file: SourceFile) => Promise<Blob>;
  readonly add: AddTrack;
  readonly send: Send;
  readonly signal: AbortSignal;
}

export type TrackOutcome =
  | { readonly status: "added" | "already"; readonly trackId: string; readonly cuesLost: boolean }
  | { readonly status: "failed"; readonly reason: string };

export const fileName = (path: string): string => path.split("/").pop() || "track";

const milliseconds = (seconds: number | null, duration: number): number | null => (seconds === null ? null : Math.min(duration, Math.round(seconds * 1000)));

type Cues = Readonly<Record<"startMs" | "introMs" | "outroMs" | "endMs", number | null>>;

/** AzuraCast's cue points over the measured ones. A measured point left outside theirs is moved inside. */
function mergedCues(had: Cues, file: SourceFile, duration: number): Cues {
  const startMs = milliseconds(file.cueIn, duration) ?? had.startMs;
  const endMs = milliseconds(file.cueOut, duration) ?? had.endMs;
  const inside = (value: number | null) => (value === null ? null : Math.min(Math.max(value, startMs ?? 0), endMs ?? duration));
  const outroMs = milliseconds(file.nextStart, duration) ?? inside(had.outroMs);
  const introMs = inside(had.introMs);
  return { startMs, introMs: introMs === null || outroMs === null ? introMs : Math.min(introMs, outroMs), outroMs, endMs };
}

/** The track's details as this station now has them, changed to what AzuraCast knew. */
function edited(row: unknown, file: SourceFile) {
  const cues = mergedCues(field(row, "cues") as Cues, file, field(row, "durationMs") as number);
  const keep = (theirs: string, ours: unknown) => theirs.trim() || String(ours);
  return {
    id: field(row, "id") as string,
    title: keep(file.title, field(row, "title")),
    artist: keep(file.artist, field(row, "artist")),
    album: keep(file.album, field(row, "album")),
    cues,
    isJingle: field(row, "isJingle") === true,
    allowLoopMix: field(row, "allowLoopMix") === true,
  };
}

/** Copies tags and cue points onto a new track. True when the cue points did not fit and were left as measured. */
async function copyDetails(deps: TrackDeps, trackId: string, file: SourceFile): Promise<boolean> {
  const [row] = rowsOf(await deps.send("GET", `/api/admin/library?id=${trackId}`), "tracks");
  if (row === undefined) return true;
  const change = edited(row, file);
  if (ok(await deps.send("POST", "/api/admin/library/edit", change))) return false;
  await deps.send("POST", "/api/admin/library/edit", { ...change, cues: field(row, "cues") });
  return true;
}

export async function bringTrack(deps: TrackDeps, file: SourceFile): Promise<TrackOutcome> {
  let audio: Blob;
  try {
    audio = await deps.download(file);
  } catch (error) {
    if (deps.signal.aborted || !(error instanceof SourceError)) throw error;
    return { status: "failed", reason: "Could not download it." };
  }
  const result = await deps.add(new File([audio], fileName(file.path)), deps.signal);
  if ("failed" in result) return { status: "failed", reason: result.failed };
  // A song that was here already keeps its details: somebody may have edited them since.
  if (!result.added) return { status: "already", trackId: result.trackId, cuesLost: false };
  return { status: "added", trackId: result.trackId, cuesLost: await copyDetails(deps, result.trackId, file) };
}
