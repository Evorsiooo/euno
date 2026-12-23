import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { sanitizeObjectKey } from "../../contracts";
import { WrongLength, type DiskFile, type DiskObjectStore } from "./DiskObjectStore";
import type { UploadGrant } from "./signedLinks";

/** The path the Node host serves stored files under. */
export const MEDIA_PATH = "/media";

export interface MediaHandlerOptions {
  readonly store: DiskObjectStore;
  /** How long a file may be reused without asking again, in seconds (an admin setting). */
  readonly cacheSeconds: () => Promise<number>;
  /** How long a browser may remember a cross-origin check, in seconds (an admin setting). */
  readonly preflightSeconds: () => Promise<number>;
  readonly log: (detail: string) => void;
  readonly now?: () => number;
}

/**
 * Any site may read a file (the player uses `crossOrigin=anonymous`) and may upload with a link it holds: the
 * signature is the only permission and no cookie is looked at.
 */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "accept-ranges, content-length, content-range, etag",
};

const refuse = (status: number, headers: Record<string, string> = {}): Response =>
  new Response(null, { status, headers: { ...CORS, "cache-control": "no-store", ...headers } });

/** The object key a `/media/...` path names, or `null` when it names none that may exist. */
export function keyOfPath(pathname: string): string | null {
  if (!pathname.startsWith(`${MEDIA_PATH}/`)) return null;
  try {
    const segments = pathname.slice(MEDIA_PATH.length + 1).split("/").map(decodeURIComponent);
    // An encoded slash would turn one segment into several after the checks.
    return segments.some((segment) => segment.includes("/")) ? null : sanitizeObjectKey(segments.join("/"));
  } catch {
    return null;
  }
}

type Span = { readonly start: number; readonly end: number } | "unsatisfiable" | null;

/** `bytes=-N`: the last N bytes. */
function suffixOf(last: number, size: number): Span {
  const length = Math.min(last, size);
  return length === 0 ? "unsatisfiable" : { start: size - length, end: size - 1 };
}

/** The one byte range a `Range` header asks for. `null`: send the whole file (no header, or one we do not serve). */
export function rangeOf(header: string | null, size: number): Span {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  const [first = "", last = ""] = match === null ? [] : [match[1], match[2]];
  if (first === "") return last === "" ? null : suffixOf(Number(last), size);
  const start = Number(first);
  if (last !== "" && Number(last) < start) return null;
  return start >= size ? "unsatisfiable" : { start, end: last === "" ? size - 1 : Math.min(Number(last), size - 1) };
}

function fileHeaders(file: DiskFile, cacheSeconds: number): Record<string, string> {
  return {
    ...CORS,
    "accept-ranges": "bytes",
    "cache-control": cacheSeconds === 0 ? "no-cache" : `public, max-age=${cacheSeconds}, immutable`,
    "content-type": file.contentType ?? "application/octet-stream",
    etag: file.etag,
    "last-modified": new Date(file.modifiedUtcMs).toUTCString(),
    // An uploaded file is never run as a page of this site.
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "cross-origin",
  };
}

async function read(options: MediaHandlerOptions, key: string, request: Request): Promise<Response> {
  const file = await options.store.find(key);
  if (file === null) return refuse(404);
  const headers = fileHeaders(file, await options.cacheSeconds());
  if (request.headers.get("if-none-match") === file.etag) return new Response(null, { status: 304, headers });
  const ifRange = request.headers.get("if-range");
  const range = ifRange === null || ifRange === file.etag ? rangeOf(request.headers.get("range"), file.bytes) : null;
  if (range === "unsatisfiable") return refuse(416, { "content-range": `bytes */${file.bytes}` });
  const length = range === null ? file.bytes : range.end - range.start + 1;
  headers["content-length"] = String(length);
  if (range !== null) headers["content-range"] = `bytes ${range.start}-${range.end}/${file.bytes}`;
  const status = range === null ? 200 : 206;
  if (request.method === "HEAD" || length === 0) return new Response(null, { status, headers });
  const stream = createReadStream(file.path, range === null ? {} : { start: range.start, end: range.end });
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers });
}

/** True when the request says what its link signed: the type, the length if it names one, and write-once if required. */
function matches(grant: UploadGrant, headers: Headers): boolean {
  const declared = headers.get("content-length");
  if (grant.once && headers.get("if-none-match") !== "*") return false;
  return headers.get("content-type") === grant.contentType && (declared === null || Number(declared) === grant.bytes);
}

/** Every refusal of a link looks the same: which part was wrong is nobody's business (ADR 0004). */
async function upload(options: MediaHandlerOptions, key: string, request: Request, arriving: Set<string>): Promise<Response> {
  const grant = options.store.links.read(key, new URL(request.url).searchParams);
  if (grant === null || (options.now?.() ?? Date.now()) > grant.expiresAtUtcMs || !matches(grant, request.headers)) return refuse(403);
  // Answered before the body is read, so a repeat of a large upload costs nothing.
  if (grant.once && (await options.store.find(key)) !== null) return refuse(412);
  // One upload of a file at a time, so one link sent many times at once cannot fill the disk.
  if (arriving.has(key)) return refuse(409);
  arriving.add(key);
  try {
    return await store(options, grant, request.body);
  } finally {
    arriving.delete(key);
  }
}

async function store(options: MediaHandlerOptions, grant: UploadGrant, body: ReadableStream<Uint8Array> | null): Promise<Response> {
  try {
    return (await options.store.write(grant, body)) === "exists" ? refuse(412) : new Response(null, { status: 200, headers: CORS });
  } catch (error) {
    if (error instanceof WrongLength) return refuse(400);
    options.log(`media: an upload was not stored: ${error instanceof Error ? error.message : "unknown_error"}`);
    return refuse((error as NodeJS.ErrnoException).code === "ENOSPC" ? 507 : 500);
  }
}

async function preflight(options: MediaHandlerOptions): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      ...CORS,
      "access-control-allow-methods": "GET, HEAD, PUT",
      "access-control-allow-headers": "content-type, if-none-match, range",
      "access-control-max-age": String(await options.preflightSeconds()),
    },
  });
}

/** Answers requests under `/media`: signed uploads, and public reads with byte ranges. */
export function createMediaHandler(options: MediaHandlerOptions): (request: Request) => Promise<Response> {
  const arriving = new Set<string>();
  return async (request) => {
    const key = keyOfPath(new URL(request.url).pathname);
    if (key === null) return refuse(404);
    try {
      if (request.method === "GET" || request.method === "HEAD") return await read(options, key, request);
      if (request.method === "PUT") return await upload(options, key, request, arriving);
      if (request.method === "OPTIONS") return await preflight(options);
      return refuse(405, { allow: "GET, HEAD, PUT, OPTIONS" });
    } catch (error) {
      options.log(`media: request failed: ${error instanceof Error ? error.message : "unknown_error"}`);
      return refuse(500);
    }
  };
}
