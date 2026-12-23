/**
 * The Add tracks flow (ux-spec 5.2): choose files, prepare each in the browser, upload the bytes straight to storage and let the
 * server check and add them. These are the shapes shared by the queue, the requests and the panel.
 */

/** What preparing one file gives: the bytes to upload and everything the Library keeps about the track. */
export interface PrepareResult {
  readonly kind: "mp3" | "m4a";
  /** The bytes to upload: an mp3 as it was, anything else converted to m4a. */
  readonly body: Blob;
  /** SHA-256 of `body`, 64 lower-case hex digits. */
  readonly hash: string;
  readonly durationMs: number;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  /** The cover picture the file carried, sent after the track is added. */
  readonly cover?: Blob | null;
  readonly bpm: number | null;
  readonly energy: number | null;
  readonly camelotKey: string | null;
  readonly beatOffsetMs: number | null;
  readonly integratedLufs: number | null;
  readonly cues: { readonly startMs: number | null; readonly introMs: number | null; readonly outroMs: number | null; readonly endMs: number | null };
}

/** Turns one chosen file into a `PrepareResult`. Rejects when the file cannot be used. Stops when the signal aborts. */
export type PrepareFile = (file: File, signal: AbortSignal) => Promise<PrepareResult>;

export type FileStatus = "waiting" | "preparing" | "uploading" | "finishing" | "done" | "failed";

/** One row of the progress panel. */
export interface FileRow {
  readonly id: string;
  readonly name: string;
  readonly status: FileStatus;
  /** Plain words for a failed or already-stored file; null otherwise. */
  readonly message: string | null;
  /** 0 to 100 while uploading, else null. */
  readonly percent: number | null;
}

export interface StartFileBody {
  readonly hash: string;
  readonly bytes: number;
  readonly kind: "mp3" | "m4a";
}

export type StartAnswer =
  | { readonly hash: string; readonly status: "exists"; readonly trackId?: string }
  | { readonly hash: string; readonly status: "upload"; readonly uploadId: string; readonly uploadUrl: string; readonly contentType: string }
  | { readonly hash: string; readonly status: "refused"; readonly reason: string };

export interface FinishBody extends Omit<PrepareResult, "kind" | "body" | "hash" | "cover"> {
  readonly uploadId: string;
  readonly isJingle: boolean;
  readonly allowLoopMix: boolean;
}

export type FinishAnswer =
  | { readonly uploadId: string; readonly status: "added"; readonly trackId: string }
  | { readonly uploadId: string; readonly status: "failed"; readonly reason: string };

/** The requests the queue makes. Null means the request failed or the answer had the wrong shape. */
export interface UploadApi {
  start(files: readonly StartFileBody[], signal: AbortSignal, timeoutSeconds: number): Promise<readonly StartAnswer[] | null>;
  finish(items: readonly FinishBody[], signal: AbortSignal, timeoutSeconds: number): Promise<readonly FinishAnswer[] | null>;
}

/** Sends the bytes to the upload link. Resolves true when storage accepted them. */
export type PutBytes = (url: string, body: Blob, contentType: string, signal: AbortSignal, onProgress: (percent: number) => void, stallSeconds: number) => Promise<boolean>;

/** Limits the queue works within (admin settings `library.maxFilesPerRequest` and `prepare.parallelJobs`). */
export interface UploadLimits {
  readonly batch: number;
  readonly parallel: number;
  /** Admin settings `library.uploadRequestSeconds` and `library.uploadStallSeconds`. */
  readonly requestSeconds: number;
  readonly stallSeconds: number;
}
