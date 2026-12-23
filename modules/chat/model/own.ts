/**
 * The person's own changes laid over the shared answer, which can be a few seconds old: what they just wrote is added,
 * what they just removed is left out.
 */
import type { Message } from "./api";

export type Own = { readonly added: readonly { readonly message: Message; readonly until: number }[]; readonly removed: readonly number[] };

export function withOwn(read: readonly Message[], own: Own, now: number): readonly Message[] {
  const ids = new Set(read.map((message) => message.id));
  const missing = own.added.filter((entry) => entry.until > now && !ids.has(entry.message.id)).map((entry) => entry.message);
  return [...read, ...missing].filter((message) => !own.removed.includes(message.id)).sort((a, b) => a.id - b.id);
}
