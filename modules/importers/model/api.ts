import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";

/** Requests to this station, with the admin's own sign-in. */

export type Reply = { readonly status: number; readonly body: unknown };
export type Send = (method: "GET" | "POST" | "PUT", path: string, body?: unknown) => Promise<Reply>;

/** Waits, or gives up at once when the run is stopped. */
export function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new Error("stopped"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, milliseconds);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

/** A sender that waits and tries again when the station says it is being asked too often. Status 0: no answer. */
export function sender(signal: AbortSignal, waits: number, fetcher: typeof sessionFetch = sessionFetch): Send {
  return async (method, path, body) => {
    for (let tries = 0; ; tries += 1) {
      let response: Response;
      try {
        response = await fetcher(path, { method, credentials: "same-origin", signal, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
      } catch (error) {
        if (signal.aborted) throw error;
        return { status: 0, body: null };
      }
      if (response.status === 429 && tries < waits) {
        await pause(Math.max(1, Number(response.headers.get("retry-after")) || 1) * 1000, signal);
        continue;
      }
      return { status: response.status, body: await response.json().catch(() => null) };
    }
  };
}

export const ok = (reply: Reply): boolean => reply.status >= 200 && reply.status < 300;

export const rowsOf = (reply: Reply, key: string): readonly unknown[] => {
  const rows = field(reply.body, key);
  return ok(reply) && Array.isArray(rows) ? rows : [];
};
