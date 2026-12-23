import type { ResponseCache } from "../../worker/app";

/** Most answers and most bytes the store may hold (admin settings, read on every write). */
export interface AnswerCacheLimits {
  readonly maxEntries: number;
  readonly maxBytes: number;
}

interface Entry {
  readonly body: ArrayBuffer;
  readonly headers: [string, string][];
  readonly status: number;
  readonly storedAtUtcMs: number;
  readonly expiresAtUtcMs: number;
  readonly size: number;
}

/** How long a shared cache may reuse an answer, in seconds. `0`: it may not be kept. */
function freshSeconds(headers: Headers): number {
  const control = (headers.get("cache-control") ?? "").toLowerCase();
  if (/no-store|no-cache|private/.test(control) || headers.has("set-cookie") || headers.has("vary")) return 0;
  const age = /(?:^|,)\s*s-maxage=(\d+)/.exec(control) ?? /(?:^|,)\s*max-age=(\d+)/.exec(control);
  return Number(age?.[1] ?? 0);
}

/**
 * The Node host's answer store for public cacheable reads: in this process's memory, bounded, and gone at a restart.
 * It only ever repeats an answer for as long as the answer itself allows; nothing canonical is kept here. Least
 * recently used answers make room first.
 */
export function createMemoryResponseCache(limits: () => Promise<AnswerCacheLimits>, now: () => number = Date.now): ResponseCache {
  const entries = new Map<string, Entry>();
  let bytes = 0;
  const drop = (key: string): void => {
    bytes -= entries.get(key)?.size ?? 0;
    entries.delete(key);
  };
  return {
    async match(key) {
      const entry = entries.get(key);
      if (entry === undefined) return null;
      drop(key);
      if (now() >= entry.expiresAtUtcMs) return null;
      entries.set(key, entry);
      bytes += entry.size;
      const headers = new Headers(entry.headers);
      // So a browser counts the time already spent here against the answer's lifetime.
      headers.set("age", String(Math.floor((now() - entry.storedAtUtcMs) / 1_000)));
      return new Response(entry.body.slice(0), { status: entry.status, headers });
    },
    async put(key, response) {
      const seconds = freshSeconds(response.headers);
      if (!response.ok || seconds === 0) return;
      const body = await response.arrayBuffer();
      const headers = [...response.headers];
      const size = body.byteLength + key.length + headers.reduce((sum, [name, value]) => sum + name.length + value.length, 0);
      const { maxEntries, maxBytes } = await limits();
      drop(key);
      if (maxEntries < 1 || size > maxBytes) return;
      for (const oldest of entries.keys()) {
        if (entries.size < maxEntries && bytes + size <= maxBytes) break;
        drop(oldest);
      }
      const storedAtUtcMs = now();
      entries.set(key, { body, headers, status: response.status, storedAtUtcMs, expiresAtUtcMs: storedAtUtcMs + seconds * 1_000, size });
      bytes += size;
    },
  };
}
