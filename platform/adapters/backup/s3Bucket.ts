import type { BackupBucket } from "../../contracts/backup";
import { createSigV4PresignedPut, signSigV4HeaderRequest, type S3SigV4Config } from "../cloudflare/sigV4";

export interface S3BucketOptions {
  readonly config: S3SigV4Config;
  readonly fetchFn: (url: string, init: RequestInit) => Promise<Response>;
  readonly timeoutMs: number;
  readonly nowFn?: () => number;
}

/** The backup storage over the S3 API, signed like the song storages (no SDK). */
export function createS3BackupBucket(options: S3BucketOptions): BackupBucket {
  const { config, fetchFn } = options;
  const now = options.nowFn ?? Date.now;
  const signal = (): AbortSignal => AbortSignal.timeout(options.timeoutMs);

  async function ask(method: "HEAD" | "GET" | "DELETE", key: string): Promise<Response> {
    const signed = await signSigV4HeaderRequest({ config, method, key, nowUtcMs: now() });
    return fetchFn(signed.url, { method, headers: signed.headers, signal: signal() });
  }
  const failed = (what: string, response: Response): Error => new Error(`backup storage ${what} answered ${response.status}`);

  return {
    async put(key, bytes, contentType) {
      const url = await createSigV4PresignedPut({ config, key, contentType, contentLength: bytes.byteLength, expiresInSeconds: 900, ifNoneMatchStar: false, nowUtcMs: now() });
      const response = await fetchFn(url, { method: "PUT", headers: { "content-type": contentType }, body: bytes as Uint8Array<ArrayBuffer>, signal: signal() });
      await response.body?.cancel();
      if (!response.ok) throw failed("put", response);
    },
    async get(key) {
      const response = await ask("GET", key);
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok) throw failed("get", response);
      return new Uint8Array(await response.arrayBuffer());
    },
    async size(key) {
      const response = await ask("HEAD", key);
      await response.body?.cancel();
      if (response.status === 404) return null;
      if (!response.ok) throw failed("head", response);
      return Number(response.headers.get("content-length") ?? "0");
    },
    async delete(key) {
      const response = await ask("DELETE", key);
      await response.body?.cancel();
      if (!response.ok && response.status !== 404) throw failed("delete", response);
    },
  };
}
