import { requestLimit } from "../session/requestLimit";
import { sessionFetch } from "../session/sessionFetch";
import { currentStation } from "./station";

/**
 * `fetch` that gives up after the station's request time limit (admin setting `station.requestTimeoutSeconds`), so no screen
 * waits for ever. The limit covers reading the answer too, so it is not cleared when the headers arrive.
 */
export function timedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const limit = requestLimit(init.signal ?? undefined, currentStation().requestTimeoutSeconds);
  return fetch(input, { ...init, signal: limit.signal });
}

/** The same limit for a request that needs a sign-in (`sessionFetch`). */
export function stationFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const limit = requestLimit(init.signal ?? undefined, currentStation().requestTimeoutSeconds);
  return sessionFetch(input, { ...init, signal: limit.signal });
}
