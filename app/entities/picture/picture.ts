import { timedFetch } from "../session/timedFetch";
import { send } from "../http/send";
import { field } from "../session/json";
import { preparePicture, type PictureLimits, type Prepared } from "./prepare";

export type PictureOwnerKind = "show" | "station_logo" | "track_cover" | "avatar";
export type PictureOutcome = "done" | "unusable" | "failed";

async function limits(signal: AbortSignal): Promise<(PictureLimits & { readonly timeoutSeconds: number | undefined }) | null> {
  const reply = await send("GET", "/api/station-settings", undefined, signal);
  const read = (key: string) => field(reply?.body, "settings", "images", key);
  const [maxUploadBytes, maxDimensionPx, qualityPercent] = [read("maxUploadBytes"), read("maxDimensionPx"), read("qualityPercent")];
  const seconds = read("uploadTimeoutSeconds");
  const timeoutSeconds = typeof seconds === "number" ? seconds : undefined;
  return typeof maxUploadBytes === "number" && typeof maxDimensionPx === "number" && typeof qualityPercent === "number" ? { maxUploadBytes, maxDimensionPx, qualityPercent, timeoutSeconds } : null;
}

/** Sends the bytes straight to storage with the one-time link. */
async function put(url: string, blob: Blob, contentType: string, signal: AbortSignal, seconds: number | undefined): Promise<boolean> {
  try {
    const response = await timedFetch(url, { method: "PUT", headers: { "content-type": contentType, "if-none-match": "*" }, body: blob, signal }, seconds);
    // 412: an earlier try already stored this file (the link never overwrites). The server checks it on attach.
    return response.ok || response.status === 412;
  } catch (error) {
    if (signal.aborted) throw error;
    return false;
  }
}

/** Gets the bytes into storage. Null when that did not work; `uploadId` is absent when the same picture is stored already. */
async function store(ownerKind: PictureOwnerKind, { hash, blob, contentType }: Prepared, signal: AbortSignal, seconds: number | undefined): Promise<{ readonly uploadId?: string } | null> {
  const started = await send("POST", "/api/admin/images/start", { ownerKind, hash, bytes: blob.size, contentType }, signal);
  const status = field(started?.body, "status");
  if (status === "stored") return {};
  const uploadId = field(started?.body, "uploadId");
  const uploadUrl = field(started?.body, "uploadUrl");
  if (status !== "upload" || typeof uploadId !== "string" || typeof uploadUrl !== "string") return null;
  return (await put(uploadUrl, blob, contentType, signal, seconds)) ? { uploadId } : null;
}

/** Prepares the file, uploads it unless it is stored already, and shows it for the owner. */
export async function setPicture(ownerKind: PictureOwnerKind, ownerId: string, file: Blob, signal: AbortSignal): Promise<PictureOutcome> {
  const allowed = await limits(signal);
  if (allowed === null) return "failed";
  const picture = await preparePicture(file, allowed);
  if (picture === null) return "unusable";
  const stored = await store(ownerKind, picture, signal, allowed.timeoutSeconds);
  if (stored === null) return "failed";
  const attached = await send("POST", "/api/admin/images/attach", { ownerKind, ownerId, hash: picture.hash, ...stored }, signal);
  return attached?.status === 200 ? "done" : "failed";
}

export async function removePicture(ownerKind: PictureOwnerKind, ownerId: string, signal: AbortSignal): Promise<PictureOutcome> {
  const reply = await send("POST", "/api/admin/images/remove", { ownerKind, ownerId }, signal);
  return reply?.status === 200 ? "done" : "failed";
}
