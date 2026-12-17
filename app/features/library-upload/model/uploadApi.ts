import { field } from "../../../entities/session/json";
import type { FinishAnswer, FinishBody, PutBytes, StartAnswer, StartFileBody, UploadApi } from "./types";

async function post(path: string, body: unknown, signal: AbortSignal): Promise<unknown> {
  try {
    const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", signal });
    return response.ok ? await response.json().catch(() => null) : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

function startAnswer(item: unknown): StartAnswer | null {
  const hash = field(item, "hash");
  const status = field(item, "status");
  if (typeof hash !== "string") return null;
  if (status === "exists") return { hash, status };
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
  async start(files: readonly StartFileBody[], signal) {
    return list(await post("/api/admin/library/upload/start", { files }, signal), "files", startAnswer);
  },
  async finish(items: readonly FinishBody[], signal) {
    return list(await post("/api/admin/library/upload/finish", { items }, signal), "items", finishAnswer);
  },
};

/** Sends the bytes with one PUT to the upload link (a plain request so the page can show progress). True when storage accepted them. */
export const putBytes: PutBytes = (url, body, contentType, signal, onProgress) =>
  new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("content-type", contentType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = () => resolve(false);
    request.onabort = () => resolve(false);
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(body);
  });
