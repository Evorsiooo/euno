import { MESSAGES } from "./messages";
import type { UploadQueue } from "./queue";

/** How one file ended: the track it is now, and whether it is new; or why it was not added, in plain words. */
export type AddOne = (file: File, signal: AbortSignal) => Promise<{ readonly trackId: string; readonly added: boolean } | { readonly failed: string }>;

export function addAndWait(queue: UploadQueue, file: File, signal: AbortSignal): ReturnType<AddOne> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("stopped"));
    const [id = ""] = queue.add([file]);
    let stop: (() => void) | null = null;
    const onAbort = () => queue.cancel();
    const look = () => {
      const row = queue.getSnapshot().find((entry) => entry.id === id);
      if (row === undefined || (row.status !== "done" && row.status !== "failed")) return;
      stop?.();
      signal.removeEventListener("abort", onAbort);
      const trackId = queue.trackIdOf(id);
      queue.clearFinished();
      if (signal.aborted) reject(new Error("stopped"));
      else if (row.status === "done" && trackId !== null) resolve({ trackId, added: row.message !== MESSAGES.alreadyStored });
      else resolve({ failed: row.message ?? MESSAGES.requestFailed });
    };
    stop = queue.subscribe(look);
    signal.addEventListener("abort", onAbort);
    look();
  });
}
