/** The browser's side of the chat routes. */
import { withBotCheck } from "../../../app/entities/bot-check/botCheck";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { timedFetch } from "../../../app/entities/session/timedFetch";

const BASE = "/api/modules/chat";
const BROWSER_KEY = "euno-sender";
const NAME_KEY = "euno-chat-name";
/** The most the server ever accepts. The admin's own lengths come with the messages. */
export const NAME_BOUND = 60;
export const TEXT_BOUND = 1_000;

export type Message = { readonly id: number; readonly atUtcMs: number; readonly name: string; readonly text: string; readonly staff: boolean };
export type Answer = { readonly messages: readonly Message[]; readonly pollSeconds: number; readonly quietPollSeconds: number; readonly quietAfterLooks: number; readonly retryMaxSeconds: number; readonly retrySpreadPercent: number; readonly cacheSeconds: number; readonly nameMaxLength: number; readonly messageMaxLength: number };
/** What the person's own request changed, to show until the shared read says the same. */
export type Change = { readonly added: Message | null; readonly removed: readonly number[] };
export type Result = Change & { readonly sent: Sent };

const isMessage = (m: unknown): m is Message => typeof field(m, "id") === "number" && typeof field(m, "name") === "string" && typeof field(m, "text") === "string";

export function answerFrom(body: unknown): Answer | null {
  const messages = field(body, "messages");
  const numbers = ["pollSeconds", "quietPollSeconds", "quietAfterLooks", "cacheSeconds", "retryMaxSeconds", "retrySpreadPercent"].map((key) => field(body, key));
  if (!Array.isArray(messages) || !numbers.every((n) => typeof n === "number")) return null;
  const [poll, quiet, looks, cache, retry, spread] = numbers as [number, number, number, number, number, number];
  const length = (key: string, most: number): number => {
    const set = field(body, key);
    return typeof set === "number" && set > 0 ? set : most;
  };
  return { nameMaxLength: length("nameMaxLength", NAME_BOUND), messageMaxLength: length("messageMaxLength", TEXT_BOUND), messages: messages.filter(isMessage), pollSeconds: Math.max(1, poll), quietPollSeconds: Math.max(1, quiet), quietAfterLooks: Math.max(1, looks), cacheSeconds: Math.max(0, cache), retryMaxSeconds: Math.max(1, retry), retrySpreadPercent: Math.min(50, Math.max(0, spread)) };
}

export async function readMessages(signal: AbortSignal): Promise<Answer | null> {
  try {
    const response = await timedFetch(`${BASE}/messages`, { signal });
    return response.ok ? answerFrom(await response.json().catch(() => null)) : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

function kept(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A browser that keeps nothing asks for the name again next time.
  }
}

export const keptName = (): string => kept(NAME_KEY) ?? "";

/** A random id this browser keeps, made only when something is first sent. */
function browserId(): string {
  const old = kept(BROWSER_KEY);
  if (old !== null && /^[A-Za-z0-9-]{16,64}$/.test(old)) return old;
  const made = crypto.randomUUID();
  keep(BROWSER_KEY, made);
  return made;
}

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), credentials: "same-origin" });

export type Sent = "sent" | "busy" | "refused";

const nothing: Change = { added: null, removed: [] };

async function resultFrom(response: Response): Promise<Result> {
  if (!response.ok) return { ...nothing, sent: response.status === 429 ? "busy" : "refused" };
  const body: unknown = await response.json().catch(() => null);
  const added = field(body, "message");
  const removed = field(body, "removed");
  return { sent: "sent", added: isMessage(added) ? added : null, removed: Array.isArray(removed) ? removed.filter((id): id is number => typeof id === "number") : [] };
}

export async function sendMessage(name: string, text: string, signal: AbortSignal): Promise<Result> {
  keep(NAME_KEY, name);
  try {
    const browser = browserId();
    return await resultFrom(await withBotCheck((headers) => timedFetch(`${BASE}/send`, { ...json({ name, text, browser }, headers), signal }), signal));
  } catch (error) {
    if (signal.aborted) throw error;
    return { ...nothing, sent: "refused" };
  }
}

/** A DJ's requests: say, delete and mute. */
export async function staffRequest(action: "say" | "delete" | "mute" | "unmute", body: unknown): Promise<Result> {
  try {
    return await resultFrom(await sessionFetch(`${BASE}/${action}`, json(body)));
  } catch {
    return { ...nothing, sent: "refused" };
  }
}

/** The signed-in person's own name, or null when there is none to show (signed in from another site). */
export async function readOwnName(signal: AbortSignal): Promise<string | null> {
  try {
    const response = await sessionFetch("/api/auth/session", { credentials: "same-origin", signal });
    const name = response.ok ? field(await response.json().catch(() => null), "user", "username") : null;
    return typeof name === "string" && name !== "" ? name : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

export type Muted = { readonly id: string; readonly name: string; readonly atUtcMs: number };

export async function readMuted(signal: AbortSignal): Promise<readonly Muted[] | null> {
  try {
    const response = await sessionFetch(`${BASE}/muted`, { credentials: "same-origin", signal });
    const muted = response.ok ? field(await response.json().catch(() => null), "muted") : undefined;
    return Array.isArray(muted) ? (muted as Muted[]) : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}
