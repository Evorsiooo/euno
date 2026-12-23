import { finishReason, MESSAGES, prepareReason, startReason } from "./messages";
import type { FileRow, FinishAnswer, FinishBody, PrepareFile, PrepareResult, PutBytes, StartAnswer, UploadApi, UploadLimits } from "./types";

export interface QueueDeps {
  readonly prepare: PrepareFile;
  readonly api: UploadApi;
  readonly put: PutBytes;
  /** Read at the start of each round, so a changed admin setting applies to the next files. */
  readonly limits: () => UploadLimits;
  readonly newId: () => string;
  /** Called after any track was added, so a list can refresh. */
  readonly onAdded?: () => void;
  /** Sends a new track's cover picture. A cover that does not go through leaves the track with the fallback. */
  readonly setCover?: (trackId: string, cover: Blob, signal: AbortSignal) => Promise<unknown>;
}

interface Entry {
  row: FileRow;
  readonly file: File;
  prepared: PrepareResult | null;
  upload: { readonly id: string; readonly url: string; readonly contentType: string } | null;
}

const isEnded = (entry: Entry): boolean => entry.row.status === "done" || entry.row.status === "failed";

/** What the server is told about each uploaded file. */
function finishBodies(sent: readonly Entry[]): FinishBody[] {
  const items: FinishBody[] = [];
  for (const entry of sent) {
    const { prepared, upload } = entry;
    if (prepared === null || upload === null) continue;
    const details = {
      durationMs: prepared.durationMs,
      title: prepared.title,
      artist: prepared.artist,
      album: prepared.album,
      bpm: prepared.bpm,
      energy: prepared.energy,
      camelotKey: prepared.camelotKey,
      beatOffsetMs: prepared.beatOffsetMs,
      integratedLufs: prepared.integratedLufs,
      cues: prepared.cues,
    };
    items.push({ ...details, uploadId: upload.id, isJingle: false, allowLoopMix: false });
  }
  return items;
}

/** Runs `work` on every item, at most `limit` at a time. Never rejects on its own: `work` handles its own failures. */
async function eachLimited<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      if (item !== undefined) await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
}

/**
 * The Add tracks queue (ux-spec 5.2). Files go through four steps in rounds of up to `batch` files: prepare in the browser, ask the
 * server for upload links (`start`), send the bytes straight to storage, then ask the server to check and add them (`finish`).
 * A file that fails keeps its prepared bytes, so Retry skips the slow step. The queue is plain code with injected parts, so it
 * is tested without a browser; `useUploadQueue` connects it to React.
 */
export class UploadQueue {
  private readonly entries: Entry[] = [];
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly FileRow[] = [];
  private controller: AbortController | null = null;
  private running = false;
  private readonly tracks = new Map<string, string>();

  constructor(private readonly deps: QueueDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): readonly FileRow[] => this.snapshot;

  /** True while any file is still being worked on (the page asks before it is left). */
  isBusy(): boolean {
    return this.entries.some((entry) => entry.row.status !== "done" && entry.row.status !== "failed");
  }

  /** Adds files and gives back the row ids, in the order of the files. */
  add(files: readonly File[]): readonly string[] {
    const ids: string[] = [];
    for (const file of files) {
      const id = this.deps.newId();
      ids.push(id);
      this.entries.push({
        row: { id, name: file.name, status: "waiting", message: null, percent: null },
        file,
        prepared: null,
        upload: null,
      });
    }
    this.publish();
    void this.run();
    return ids;
  }

  /** The track a finished file became or already was, or null (not finished or failed). */
  trackIdOf(id: string): string | null {
    return this.tracks.get(id) ?? null;
  }

  retry(id: string): void {
    const entry = this.entries.find((candidate) => candidate.row.id === id);
    if (entry?.row.status !== "failed") return;
    entry.upload = null;
    this.set(entry, { status: "waiting", message: null, percent: null });
    void this.run();
  }

  retryAllFailed(): void {
    for (const entry of this.entries) {
      if (entry.row.status === "failed") {
        entry.upload = null;
        this.set(entry, { status: "waiting", message: null, percent: null });
      }
    }
    void this.run();
  }

  /** Stops everything that is not done. Those files show as cancelled and can be retried. */
  cancel(): void {
    this.controller?.abort();
    for (const entry of this.entries) {
      if (entry.row.status !== "done" && entry.row.status !== "failed") this.set(entry, { status: "failed", message: MESSAGES.cancelled, percent: null });
    }
  }

  /** Removes finished and failed rows from the panel. */
  clearFinished(): void {
    const keep = this.entries.filter((entry) => entry.row.status !== "done" && entry.row.status !== "failed");
    this.entries.splice(0, this.entries.length, ...keep);
    this.publish();
  }

  private publish(): void {
    this.snapshot = this.entries.map((entry) => entry.row);
    for (const listener of this.listeners) listener();
  }

  private set(entry: Entry, change: Partial<FileRow>): void {
    entry.row = { ...entry.row, ...change };
    this.publish();
  }

  private fail(entry: Entry, message: string): void {
    this.set(entry, { status: "failed", message, percent: null });
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const limits = this.deps.limits();
        const { batch } = limits;
        const chunk = this.entries.filter((entry) => entry.row.status === "waiting").slice(0, Math.max(1, batch));
        if (chunk.length === 0) break;
        this.controller = new AbortController();
        const signal = this.controller.signal;
        try {
          await this.round(chunk, limits, signal);
        } catch {
          // A cancel makes the requests reject; anything else is a real failure and is shown on the rows below.
          if (!signal.aborted) for (const entry of chunk) if (!isEnded(entry)) this.fail(entry, MESSAGES.requestFailed);
        }
      }
    } finally {
      this.running = false;
      this.controller = null;
    }
  }

  private async round(chunk: readonly Entry[], limits: UploadLimits, signal: AbortSignal): Promise<void> {
    const { parallel } = limits;
    await eachLimited(chunk, parallel, (entry) => this.prepareOne(entry, signal));
    const ready = chunk.filter((entry) => entry.row.status === "preparing" && entry.prepared !== null);
    if (ready.length === 0 || signal.aborted) return;
    const answers = await this.deps.api.start(
      ready.map((entry) => ({ hash: entry.prepared?.hash ?? "", bytes: entry.prepared?.body.size ?? 0, kind: entry.prepared?.kind ?? "mp3" })),
      signal,
      limits.requestSeconds,
    );
    if (signal.aborted) return;
    if (answers === null) {
      for (const entry of ready) this.fail(entry, MESSAGES.requestFailed);
      return;
    }
    const sending = this.applyStart(ready, answers);
    await eachLimited(sending, parallel, (entry) => this.sendOne(entry, signal, limits.stallSeconds));
    const sent = sending.filter((entry) => entry.row.status === "finishing");
    if (sent.length > 0 && !signal.aborted) await this.finishAll(sent, signal, limits.requestSeconds);
  }

  private async prepareOne(entry: Entry, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    this.set(entry, { status: "preparing", message: null, percent: null });
    if (entry.prepared !== null) return;
    try {
      entry.prepared = await this.deps.prepare(entry.file, signal);
    } catch (error) {
      // A cancel has already marked the row; anything else means this file cannot be used.
      if (!signal.aborted) this.fail(entry, prepareReason(error));
    }
  }

  private stored(entry: Entry, trackId: string | undefined): void {
    if (trackId !== undefined) this.tracks.set(entry.row.id, trackId);
    this.set(entry, { status: "done", message: MESSAGES.alreadyStored, percent: null });
  }

  /** Marks files that need no upload and returns the ones that do. */
  private applyStart(ready: readonly Entry[], answers: readonly StartAnswer[]): Entry[] {
    const sending: Entry[] = [];
    ready.forEach((entry, index) => {
      // The server answers in the order of the request; the hash check guards against a mismatch.
      const answer = answers[index]?.hash === entry.prepared?.hash ? answers[index] : undefined;
      if (answer === undefined) this.fail(entry, MESSAGES.requestFailed);
      else if (answer.status === "exists") this.stored(entry, answer.trackId);
      else if (answer.status === "refused") this.fail(entry, startReason(answer.reason));
      else {
        entry.upload = { id: answer.uploadId, url: answer.uploadUrl, contentType: answer.contentType };
        this.set(entry, { status: "uploading", percent: 0 });
        sending.push(entry);
      }
    });
    return sending;
  }

  private async sendOne(entry: Entry, signal: AbortSignal, stallSeconds: number): Promise<void> {
    const { prepared, upload } = entry;
    if (prepared === null || upload === null) return;
    let accepted = false;
    try {
      accepted = await this.deps.put(upload.url, prepared.body, upload.contentType, signal, (percent) => this.set(entry, { percent }), stallSeconds);
    } catch {
      accepted = false;
    }
    if (signal.aborted) return;
    if (accepted) this.set(entry, { status: "finishing", percent: null });
    else this.fail(entry, MESSAGES.uploadFailed);
  }

  private async finishAll(sent: readonly Entry[], signal: AbortSignal, timeoutSeconds: number): Promise<void> {
    const items = finishBodies(sent);
    const answers = await this.deps.api.finish(items, signal, timeoutSeconds);
    if (signal.aborted) return;
    const added = sent.map((entry) => this.settle(entry, answers));
    if (added.some((track) => track !== null)) this.deps.onAdded?.();
    // One at a time: the tracks are already in, and pictures can wait.
    for (const track of added) if (track?.cover && !signal.aborted) await this.sendCover(track.id, track.cover, signal, timeoutSeconds);
  }

  /** A cover never fails its track, and a stuck one gives up so the files behind it still go. */
  private async sendCover(trackId: string, cover: Blob, signal: AbortSignal, timeoutSeconds: number): Promise<void> {
    const limit = new AbortController();
    const stop = () => limit.abort();
    const timer = setTimeout(stop, timeoutSeconds * 1000);
    signal.addEventListener("abort", stop);
    try {
      await this.deps.setCover?.(trackId, cover, limit.signal);
    } catch {
      // The track is in; it just has no picture.
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  }

  /** Marks one finished file from the server's answers. Gives the new track when it was added. */
  private settle(entry: Entry, answers: readonly FinishAnswer[] | null): { readonly id: string; readonly cover: Blob | null } | null {
    const answer = answers?.find((candidate) => candidate.uploadId === entry.upload?.id);
    if (answer?.status !== "added") {
      this.fail(entry, answer === undefined ? MESSAGES.requestFailed : finishReason(answer.reason));
      return null;
    }
    this.tracks.set(entry.row.id, answer.trackId);
    this.set(entry, { status: "done", message: null, percent: null });
    return { id: answer.trackId, cover: entry.prepared?.cover ?? null };
  }
}
