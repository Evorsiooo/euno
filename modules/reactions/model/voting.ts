/**
 * What this browser remembers about its own votes. The server is never asked what someone voted: the browser keeps
 * it, so a listener costs no read.
 */
export type Vote = 1 | 0 | -1;

type Store = Pick<Storage, "getItem" | "setItem">;

const VOTER_KEY = "euno.reactions.voter";
const VOTES_KEY = "euno.reactions.votes";
/** Oldest votes are forgotten past this, so the browser's store cannot grow without end. */
export const REMEMBERED = 500;

function read(store: Store, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function write(store: Store, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    // A browser that keeps nothing still votes; it just forgets on reload.
  }
}

/** A random id for this browser. `make` creates one the first time. */
export function voterId(store: Store, make: () => string): string {
  const kept = read(store, VOTER_KEY);
  if (kept !== null) return kept;
  const made = make();
  write(store, VOTER_KEY, made);
  return made;
}

function votes(store: Store): [string, Vote][] {
  try {
    const list: unknown = JSON.parse(read(store, VOTES_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((entry): entry is [string, Vote] => Array.isArray(entry) && typeof entry[0] === "string" && (entry[1] === 1 || entry[1] === -1)) : [];
  } catch {
    return [];
  }
}

export function rememberedVote(store: Store, target: string): Vote {
  return votes(store).find(([key]) => key === target)?.[1] ?? 0;
}

export function rememberVote(store: Store, target: string, vote: Vote): void {
  const others = votes(store).filter(([key]) => key !== target);
  const next: [string, Vote][] = vote === 0 ? others : [...others, [target, vote]];
  write(store, VOTES_KEY, JSON.stringify(next.slice(-REMEMBERED)));
}

/** Pressing the pressed one takes it back. */
export const pressed = (current: Vote, press: 1 | -1): Vote => (current === press ? 0 : press);
