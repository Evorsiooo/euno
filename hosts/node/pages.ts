import { isServerPath } from "../../core/net/serverPath";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

/**
 * Serves the built web pages (`dist/client`) beside the API, the way the Cloudflare host's static assets do: a file
 * that exists is sent as it is, and any other page address gets `index.html`, so `/sign-in` or `/embed` opens the app.
 * Everything under `/api` goes to the shared app unchanged. A missing file under `/assets` stays a 404.
 */
type Api = (request: Request) => Response | Promise<Response>;

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

/** The file an address names inside `root`, or `null` when it names nothing that may be sent. */
async function fileFor(root: string, pathname: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // Hidden files are build notes, and a `..` or a backslash is an attempt to leave the folder.
  if (/\/\.|\\|\0/.test(decoded)) return null;
  const path = join(root, decoded);
  if (!path.startsWith(root + sep)) return null;
  const found = await stat(path).catch(() => null);
  return found?.isFile() === true ? path : null;
}

/** The same headers as `public/_headers` sets on the Cloudflare host. Only `/embed` may be framed by other sites. */
function securityHeaders(pathname: string): Record<string, string> {
  return {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    ...(pathname === "/embed" ? {} : { "content-security-policy": "frame-ancestors 'self'" }),
  };
}

/** Text that shrinks well. Pictures and fonts are compressed already. */
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".wasm", ".webmanifest"]);
const squeeze = promisify(gzip);

/** Each file is compressed once per version, not once per visitor. */
const compressed = new Map<string, { readonly from: Buffer; readonly to: Buffer }>();

async function gzipped(path: string, body: Buffer): Promise<Buffer> {
  const kept = compressed.get(path);
  if (kept?.from.equals(body) === true) return kept.to;
  const to = await squeeze(body);
  compressed.set(path, { from: body, to });
  return to;
}

function acceptsGzip(request: Request): boolean {
  return (request.headers.get("accept-encoding") ?? "").split(",").some((entry) => {
    const [name, ...params] = entry.split(";").map((part) => part.trim().toLowerCase());
    return name === "gzip" && !params.some((param) => /^q=0(\.0*)?$/.test(param));
  });
}

/** The bytes to send this browser, and the headers that say what they are. */
async function encoded(path: string, body: Buffer, request: Request): Promise<{ readonly bytes: Buffer; readonly headers: Record<string, string> }> {
  if (!COMPRESSIBLE.has(extname(path).toLowerCase())) return { bytes: body, headers: {} };
  const vary = { vary: "Accept-Encoding" };
  return acceptsGzip(request) ? { bytes: await gzipped(path, body), headers: { ...vary, "content-encoding": "gzip" } } : { bytes: body, headers: vary };
}

async function send(path: string, cache: string, request: Request): Promise<Response> {
  const body = await readFile(path);
  const { bytes, headers: encoding } = await encoded(path, body, request);
  const headers: Record<string, string> = { ...securityHeaders(new URL(request.url).pathname), ...encoding, "cache-control": cache };
  // Files whose address does not change with their content are checked again by the browser, and not sent twice.
  if (cache === "no-cache") {
    headers.etag = `"${createHash("sha256").update(bytes).digest("base64url")}"`;
    if (request.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
  }
  headers["content-type"] = TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
  headers["content-length"] = String(bytes.byteLength);
  return new Response(request.method === "HEAD" ? null : new Uint8Array(bytes), { headers });
}

export function withPages(webRoot: string, api: Api): Api {
  const root = resolve(webRoot);
  return async (request) => {
    const { pathname } = new URL(request.url);
    if (isServerPath(pathname)) return api(request);
    if (request.method !== "GET" && request.method !== "HEAD") return api(request);
    const index = join(root, "index.html");
    if ((await stat(index).catch(() => null)) === null) return api(request);
    const file = await fileFor(root, pathname);
    // Built files carry a hash of their content in the name, so they never change; the page itself may.
    if (file !== null) return send(file, file.startsWith(join(root, "assets") + sep) ? "public, max-age=31536000, immutable" : "no-cache", request);
    if (pathname.startsWith("/assets/") || pathname.includes("/.")) return new Response("Not found", { status: 404 });
    return send(index, "no-cache", request);
  };
}
