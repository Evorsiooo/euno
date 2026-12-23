import { requestLimit } from "../session/requestLimit";
import { sessionFetch } from "../session/sessionFetch";
import { currentStation } from "./station";

/**
 * `sessionFetch` that gives up after the station's request time limit (admin setting `station.requestTimeoutSeconds`), so
 * no screen waits for ever. The limit covers reading the answer too, so it is not cleared when the headers arrive.
 */
export function stationFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const limit = requestLimit(init.signal ?? undefined, currentStation().requestTimeoutSeconds);
  return sessionFetch(input, { ...init, signal: limit.signal });
}
