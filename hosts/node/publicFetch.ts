import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { Readable } from "node:stream";
import { privateHost } from "../../core/net/privateHost";

/**
 * Calls an address that a person typed (a webhook, an AI app's description) without letting it reach this machine or
 * its network. The name is looked up as the connection is made, so the address that was checked is the one connected
 * to. Only `https`, and a redirect is handed back, never followed. Workers hosts need none of this (ADR 0004).
 */
export type Resolve = (hostname: string, done: (error: Error | null, addresses: readonly LookupAddress[]) => void) => void;

const resolveAll: Resolve = (hostname, done) => dnsLookup(hostname, { all: true, verbatim: true }, done);

/** A looked-up address in the form `privateHost` reads. */
const written = ({ address, family }: LookupAddress): string => (family === 6 ? `[${address}]` : address);

export function guardedLookup(resolve: Resolve): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, (error, addresses) => {
      const first = addresses[0];
      // One private address among public ones is enough: which one is connected to is not ours to choose.
      const refused = error ?? (first === undefined || addresses.some((found) => privateHost(written(found))) ? new Error("address not allowed") : null);
      if (refused !== null || first === undefined) callback(refused, "", 0);
      else if (options.all === true) callback(null, [...addresses]);
      else callback(null, first.address, first.family);
    });
  };
}

export function createPublicFetch(resolve: Resolve = resolveAll): (url: string, init: RequestInit) => Promise<Response> {
  const lookup = guardedLookup(resolve);
  return (url, init) =>
    new Promise((done, fail) => {
      const target = new URL(url);
      // A literal address is never looked up, so it is checked here.
      if (target.protocol !== "https:" || privateHost(target.hostname)) {
        fail(new TypeError("address not allowed"));
        return;
      }
      const body = typeof init.body === "string" || init.body instanceof Uint8Array ? init.body : null;
      const headers = Object.fromEntries(new Headers(init.headers));
      if (body !== null) headers["content-length"] = String(typeof body === "string" ? Buffer.byteLength(body) : body.byteLength);
      const request = httpsRequest(target, { method: init.method ?? "GET", headers, lookup, agent: false, ...(init.signal ? { signal: init.signal } : {}) }, (answer) => {
        const status = answer.statusCode ?? 0;
        const answered = new Headers();
        for (const [name, value] of Object.entries(answer.headers)) {
          if (value !== undefined) answered.set(name, Array.isArray(value) ? value.join(", ") : value);
        }
        const empty = status === 204 || status === 205 || status === 304;
        if (empty) answer.resume();
        try {
          done(new Response(empty ? null : (Readable.toWeb(answer) as ReadableStream<Uint8Array>), { status, headers: answered }));
        } catch (error) {
          answer.destroy();
          fail(error instanceof Error ? error : new Error("unreadable answer"));
        }
      });
      request.on("error", fail);
      // Some answers (101, "switching protocols") only close the connection: no response and no error.
      request.once("close", () => fail(new TypeError("no answer")));
      request.end(body ?? undefined);
    });
}
