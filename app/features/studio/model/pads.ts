/** The jingle pads: which jingle sits on which pad. The DJ's choice is kept in this browser. */
import { field } from "../../../entities/session/json";
import { send as sendRequest } from "../../../entities/http/send";

export type Jingle = { readonly id: string; readonly title: string; readonly url: string };

/** One entry per pad: a jingle id, "" for a pad the DJ emptied, null for one left to the station. */
export type PadChoice = readonly (string | null)[];

const KEY = "euno:pads";
/** A stop against a server that never says it has no more pages. */
const MAX_PAGES = 50;

export function readPadChoice(storage: Pick<Storage, "getItem"> = window.localStorage): PadChoice {
  try {
    const value: unknown = JSON.parse(storage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.map((entry) => (typeof entry === "string" ? entry : null)) : [];
  } catch {
    return [];
  }
}

export function writePadChoice(choice: PadChoice, storage: Pick<Storage, "setItem"> = window.localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify(choice));
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
}

/** The jingle on each pad. Pads the DJ has not set take the jingles not chosen elsewhere, in the Library's order. */
export function padsFor(count: number, jingles: readonly Jingle[], choice: PadChoice): readonly (Jingle | null)[] {
  const byId = new Map(jingles.map((jingle) => [jingle.id, jingle]));
  const chosen = new Set(choice.slice(0, count));
  const free = jingles.filter((jingle) => !chosen.has(jingle.id));
  return Array.from({ length: count }, (_, pad) => {
    const id = choice[pad] ?? null;
    if (id === "") return null;
    // A jingle that has left the Library frees its pad.
    return (id === null ? undefined : byId.get(id)) ?? free.shift() ?? null;
  });
}

function jingleFrom(value: unknown): Jingle | null {
  const id = field(value, "id");
  const title = field(value, "title");
  const url = field(value, "url");
  return typeof id === "string" && typeof title === "string" && typeof url === "string" ? { id, title, url } : null;
}

/** Every jingle in the Library, or null when the server did not answer. */
export async function readJingles(channelId: string, signal: AbortSignal, send: typeof sendRequest = sendRequest): Promise<readonly Jingle[] | null> {
  const jingles: Jingle[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const cursor: string = after === null ? "" : `&after=${encodeURIComponent(after)}`;
    const reply = await send("GET", `/api/studio/tracks?channelId=${encodeURIComponent(channelId)}&jingle=yes${cursor}`, undefined, signal);
    const tracks = field(reply?.body, "tracks");
    if (reply?.status !== 200 || !Array.isArray(tracks)) return null;
    jingles.push(...tracks.map(jingleFrom).filter((jingle): jingle is Jingle => jingle !== null));
    const next = field(reply.body, "next");
    if (typeof next !== "string") break;
    after = next;
  }
  return jingles;
}
