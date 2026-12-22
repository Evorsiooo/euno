import { stationFetch } from "../station/stationFetch";
export type Reply = { readonly status: number; readonly body: unknown };

/** Sends one request. Gives null when the network failed; a cancelled request rejects so the caller can ignore it. */
export async function send(method: "GET" | "POST", path: string, body: unknown, signal: AbortSignal): Promise<Reply | null> {
  try {
    const response = await stationFetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      credentials: "same-origin",
      signal,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}
