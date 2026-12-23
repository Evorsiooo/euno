import { field } from "../../../entities/session/json";
import { requestLimit } from "../../../entities/session/requestLimit";
import type { FinishAnswer, FinishBody, PutBytes, StartAnswer, StartFileBody, UploadApi } from "./types";
import { sessionFetch } from "../../../entities/session/sessionFetch";

async function post(path: string, body: unknown, outer: AbortSignal, timeoutSeconds: number): Promise<unknown> {
  // A request that takes longer than the admin's limit counts as failed; a cancel still rejects so the caller can tell the difference.
  const limit = requestLimit(outer, timeoutSeconds);
  try {
    const response = await sessionFetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", signal: limit.signal }, timeoutSeconds);
    return response.ok ? await response.json().catch(() => null) : null;
  } catch (error) {
    if (outer.aborted) throw error;
    return null;
  } finally {
    limit.done();
  }
}

function startAnswer(item: unknown): StartAnswer | null {
  const hash = field(item, "hash");
  const status = field(item, "status");
  if (typeof hash !== "string") return null;
  const trackId = field(item, "trackId");
  if (status === "exists") return { hash, status, ...(typeof trackId === "string" ? { trackId } : {}) };
  if (status === "refused") {
    const reason = field(item, "reason");
    return { hash, status, reason: typeof reason === "string" ? reason : "" };
  }
  const uploadId = field(item, "uploadId");
  const uploadUrl = field(item, "uploadUrl");
  const contentType = field(item, "contentType");
  if (status === "upload" && typeof uploadId === "string" && typeof uploadUrl === "string" && typeof contentType === "string") return { hash, status, uploadId, uploadUrl, contentType };
  return null;
}

function finishAnswer(item: unknown): FinishAnswer | null {
  const uploadId = field(item, "uploadId");
  const status = field(item, "status");
  if (typeof uploadId !== "string") return null;
  const trackId = field(item, "trackId");
  if (status === "added" && typeof trackId === "string") return { uploadId, status, trackId };
  const reason = field(item, "reason");
  return status === "failed" ? { uploadId, status, reason: typeof reason === "string" ? reason : "" } : null;
}

function list<T>(body: unknown, key: string, read: (item: unknown) => T | null): readonly T[] | null {
  const items = field(body, key);
  if (!Array.isArray(items)) return null;
  const answers = items.map(read);
  return answers.every((answer) => answer !== null) ? answers : null;
}

/** The two upload requests. Null means the request failed or the answer had the wrong shape. */
export const uploadApi: UploadApi = {
  async start(files: readonly StartFileBody[], signal, timeoutSeconds) {
    return list(await post("/api/admin/library/upload/start", { files }, signal, timeoutSeconds), "files", startAnswer);
  },
  async finish(items: readonly FinishBody[], signal, timeoutSeconds) {
    return list(await post("/api/admin/library/upload/finish", { items }, signal, timeoutSeconds), "items", finishAnswer);
  },
};

/**
 * Sends the bytes with one PUT to the upload link (a plain request so the page can show progress). True when storage accepted them.
 * A watchdog gives the upload up when no progress arrives for `stallSeconds`.
 */
export const putBytes: PutBytes = (url, body, contentType, signal, onProgress, stallSeconds) =>
  new Promise((resolve) => {
    const request = new XMLHttpRequest();
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const arm = (): void => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => request.abort(), stallSeconds * 1000);
    };
    const end = (ok: boolean): void => {
      clearTimeout(watchdog);
      signal.removeEventListener("abort", onAbort);
      resolve(ok);
    };
    const onAbort = (): void => request.abort();
    request.open("PUT", url);
    request.setRequestHeader("content-type", contentType);
    // The link is write-once: this header is part of its signature, so storage refuses the PUT without it.
    request.setRequestHeader("if-none-match", "*");
    request.upload.onprogress = (event) => {
      arm();
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    // 412: an earlier try already stored this file. The finish request checks what is there.
    request.onload = () => end((request.status >= 200 && request.status < 300) || request.status === 412);
    request.onerror = () => end(false);
    request.onabort = () => end(false);
    signal.addEventListener("abort", onAbort, { once: true });
    arm();
    request.send(body);
  });
