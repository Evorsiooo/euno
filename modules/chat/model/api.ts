/** The browser's side of the chat routes. */
import { withBotCheck } from "../../../app/entities/bot-check/botCheck";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { timedFetch } from "../../../app/entities/session/timedFetch";

const BASE = "/api/modules/chat";
const BROWSER_KEY = "euno-sender";
const NAME_KEY = "euno-chat-name";
/** The most the server ever accepts; the admin can set less, and the server then refuses. */
export const NAME_BOUND = 60;
export const TEXT_BOUND = 1_000;

export type Message = { readonly id: number; readonly atUtcMs: number; readonly name: string; readonly text: string; readonly staff: boolean };
export type Answer = { readonly messages: readonly Message[]; readonly pollSeconds: number; readonly quietPollSeconds: number };

export function answerFrom(body: unknown): Answer | null {
  const messages = field(body, "messages");
  const poll = field(body, "pollSeconds");
  const quiet = field(body, "quietPollSeconds");
  if (!Array.isArray(messages) || typeof poll !== "number" || typeof quiet !== "number") return null;
  const usable = (messages as Message[]).filter((m) => typeof m.id === "number" && typeof m.name === "string" && typeof m.text === "string");
  return { messages: usable, pollSeconds: Math.max(1, poll), quietPollSeconds: Math.max(1, quiet) };
}

/** `fresh` skips the browser's stored answer, after the person's own change. */
export async function readMessages(fresh: boolean, signal: AbortSignal): Promise<Answer | null> {
  try {
    const response = await timedFetch(`${BASE}/messages`, { signal, ...(fresh ? { cache: "no-cache" as const } : {}) });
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

const sentFrom = (response: Response): Sent => (response.ok ? "sent" : response.status === 429 ? "busy" : "refused");

export async function sendMessage(name: string, text: string, signal: AbortSignal): Promise<Sent> {
  keep(NAME_KEY, name);
  try {
    const browser = browserId();
    return sentFrom(await withBotCheck((headers) => timedFetch(`${BASE}/send`, { ...json({ name, text, browser }, headers), signal }), signal));
  } catch (error) {
    if (signal.aborted) throw error;
    return "refused";
  }
}

/** A DJ's requests: say, delete and mute. */
export async function staffRequest(action: "say" | "delete" | "mute" | "unmute", body: unknown): Promise<Sent> {
  try {
    return sentFrom(await sessionFetch(`${BASE}/${action}`, json(body)));
  } catch {
    return "refused";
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
