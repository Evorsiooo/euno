import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, readdirSync, rmSync } from "node:fs";
import { link, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { sanitizeObjectKey, type ByteRange, type ObjectBackend, type PresignedPutRequest } from "../../contracts";
import { createLinkSigner, type LinkSigner, type UploadGrant } from "./signedLinks";

/** An upload whose length is not what its link allows. */
export class WrongLength extends Error {}

export interface DiskFile {
  readonly path: string;
  readonly bytes: number;
  readonly etag: string;
  readonly modifiedUtcMs: number;
  readonly contentType: string | null;
}

export interface DiskObjectStoreOptions {
  /** The folder the store owns. It holds `objects/`, `meta/` (content types) and `tmp/` (uploads in progress). */
  readonly root: string;
  /** Signs upload links. */
  readonly secret: string;
  /** Where the files are served: a path such as `/media`, or a whole address ending in one. */
  readonly baseUrl: string;
}

const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code;
/** The file system's ways of saying there is no file under this name. */
const ABSENT = new Set(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "EISDIR"]);

/**
 * Objects as files in one folder, for a host that runs one long-lived process (ADR 0003). A file appears whole or not
 * at all: bytes go to `tmp/` first and are then given their name in one step. Nothing outside `root` can be named.
 */
export class DiskObjectStore implements ObjectBackend {
  private readonly root: string;
  readonly baseUrl: string;
  readonly links: LinkSigner;

  constructor(options: DiskObjectStoreOptions) {
    this.root = path.resolve(options.root);
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.links = createLinkSigner(options.secret);
    for (const folder of ["objects", "meta", "tmp"]) mkdirSync(path.join(this.root, folder), { recursive: true });
    // Left by a process that stopped during an upload. Only this process uses the folder (one instance).
    for (const name of readdirSync(path.join(this.root, "tmp"))) rmSync(path.join(this.root, "tmp", name), { force: true });
  }

  private file(folder: "objects" | "meta", key: string): string {
    const base = path.join(this.root, folder);
    const full = path.resolve(base, sanitizeObjectKey(key));
    if (!full.startsWith(base + path.sep)) throw new Error("Invalid object key: outside the storage folder");
    return full;
  }

  async find(key: string): Promise<DiskFile | null> {
    const file = this.file("objects", key);
    try {
      const found = await stat(file);
      if (!found.isFile()) return null;
      const contentType = await readFile(this.file("meta", key), "utf8").catch(() => null);
      const etag = `"${found.size.toString(16)}-${Math.trunc(found.mtimeMs).toString(16)}"`;
      return { path: file, bytes: found.size, etag, modifiedUtcMs: found.mtimeMs, contentType };
    } catch (error) {
      if (ABSENT.has(code(error) ?? "")) return null;
      throw error;
    }
  }

  async head(key: string): Promise<{ readonly bytes: number; readonly etag: string; readonly contentType: string | null } | null> {
    const found = await this.find(key);
    return found === null ? null : { bytes: found.bytes, etag: found.etag, contentType: found.contentType };
  }

  async readRange(key: string, range: ByteRange): Promise<Uint8Array> {
    const handle = await open(this.file("objects", key), "r");
    try {
      const { size } = await handle.stat();
      const wanted = Math.max(0, Math.min(size, range.endByte + 1) - range.startByte);
      const buffer = new Uint8Array(wanted);
      let filled = 0;
      while (filled < wanted) {
        const { bytesRead } = await handle.read(buffer, filled, wanted - filled, range.startByte + filled);
        if (bytesRead === 0) break;
        filled += bytesRead;
      }
      return buffer.subarray(0, filled);
    } finally {
      await handle.close();
    }
  }

  async delete(key: string): Promise<void> {
    for (const folder of ["objects", "meta"] as const) {
      await rm(this.file(folder, key), { force: true }).catch((error: unknown) => {
        if (!ABSENT.has(code(error) ?? "")) throw error;
      });
    }
  }

  async presignPut(request: PresignedPutRequest, nowUtcMs: number): Promise<{ readonly uploadUrl: string; readonly expiresAtUtcMs: number }> {
    const expiresAtUtcMs = nowUtcMs + Math.trunc(request.expiresInSeconds * 1_000);
    const query = this.links.query({ key: request.key, contentType: request.contentType, bytes: request.maxBytes, expiresAtUtcMs, once: request.ifNoneMatchStar });
    return { uploadUrl: `${this.publicUrl(request.key)}?${query}`, expiresAtUtcMs };
  }

  publicUrl(key: string): string {
    return `${this.baseUrl}/${sanitizeObjectKey(key).split("/").map(encodeURIComponent).join("/")}`;
  }

  /**
   * Streams an upload the grant allows into place. `"exists"`: a write-once key already holds a file.
   * Throws `WrongLength` when the body is not exactly the granted length; nothing is kept then.
   */
  async write(grant: UploadGrant, body: ReadableStream<Uint8Array> | null): Promise<"stored" | "exists"> {
    const temporary = path.join(this.root, "tmp", randomUUID());
    let received = 0;
    const count = new Transform({
      transform(chunk: Uint8Array, _encoding, done) {
        received += chunk.byteLength;
        done(received > grant.bytes ? new WrongLength() : null, chunk);
      },
    });
    try {
      const source = body === null ? Readable.from([]) : Readable.fromWeb(body as NodeReadableStream<Uint8Array>);
      await pipeline(source, count, createWriteStream(temporary, { flags: "wx", flush: true }));
      if (received !== grant.bytes) throw new WrongLength();
      return await this.publish(temporary, grant);
    } finally {
      await Promise.all([rm(temporary, { force: true }), rm(`${temporary}.type`, { force: true })]);
    }
  }

  private async publish(temporary: string, grant: UploadGrant): Promise<"stored" | "exists"> {
    const object = this.file("objects", grant.key);
    const meta = this.file("meta", grant.key);
    await Promise.all([mkdir(path.dirname(object), { recursive: true }), mkdir(path.dirname(meta), { recursive: true })]);
    if (grant.once && (await this.find(grant.key)) !== null) return "exists";
    // The type is in place before the file can be read. It is renamed in too, so it is never half written.
    await writeFile(`${temporary}.type`, grant.contentType, "utf8");
    await rename(`${temporary}.type`, meta);
    if (!grant.once) {
      await rename(temporary, object);
      return "stored";
    }
    try {
      // A hard link fails when the name is taken, so two uploads of one key cannot both win.
      await link(temporary, object);
    } catch (error) {
      if (code(error) === "EEXIST") return "exists";
      // A volume without hard links: the check above and this rename are safe within the one process.
      if ((await this.find(grant.key)) !== null) return "exists";
      await rename(temporary, object);
    }
    return "stored";
  }
}
