/** The browser's side of the call-in routes. */
import { withBotCheck } from "../../../app/entities/bot-check/botCheck";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { timedFetch } from "../../../app/entities/session/timedFetch";
import { readJoin, type VoiceJoin } from "../../../app/entities/voice/join";

const BASE = "/api/modules/call-ins";
/** The most the server ever accepts. The admin's own length comes with the open answer. */
export const NAME_BOUND = 60;

const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), credentials: "same-origin" });

async function bodyOf(request: Promise<Response>): Promise<unknown> {
  try {
    const response = await request;
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function readOpen(signal: AbortSignal): Promise<{ readonly open: boolean; readonly seconds: number; readonly nameMax: number } | null> {
  const body = await bodyOf(timedFetch(`${BASE}/open`, { signal }));
  const open = field(body, "open");
  const seconds = field(body, "openPollSeconds");
  const set = field(body, "nameMaxLength");
  const nameMax = typeof set === "number" && set > 0 ? set : NAME_BOUND;
  return typeof open === "boolean" && typeof seconds === "number" ? { open, seconds: Math.max(1, seconds), nameMax } : null;
}

export type Ticket = { readonly id: string; readonly key: string; readonly pollSeconds: number; readonly renewBeforeSeconds: number };

export async function askToCall(name: string, signal: AbortSignal): Promise<Ticket | null> {
  const body = await bodyOf(withBotCheck((headers) => timedFetch(`${BASE}/ask`, { ...post({ name }, headers), signal }), signal));
  const id = field(body, "id");
  const key = field(body, "key");
  const seconds = field(body, "pollSeconds");
  const renew = field(body, "renewBeforeSeconds");
  return typeof id === "string" && typeof key === "string" && typeof seconds === "number" && typeof renew === "number" ? { id, key, pollSeconds: Math.max(1, seconds), renewBeforeSeconds: renew } : null;
}

export type Mine = { readonly status: "waiting" | "air" | "ended"; readonly muted: boolean; readonly providerId: string | null; readonly rejoin?: boolean };

export async function readMine({ id, key }: Ticket): Promise<Mine | null> {
  const body = await bodyOf(timedFetch(`${BASE}/mine`, post({ id, key })));
  const status = field(body, "status");
  if (status !== "waiting" && status !== "air" && status !== "ended") return null;
  const providerId = field(body, "providerId");
  return { status, muted: field(body, "muted") === true, providerId: typeof providerId === "string" ? providerId : null, rejoin: field(body, "rejoin") === true };
}

export async function readCallJoin({ id, key }: Ticket): Promise<VoiceJoin | null> {
  return readJoin(field(await bodyOf(timedFetch(`${BASE}/join`, post({ id, key }))), "join"));
}

export function leaveCall({ id, key }: Ticket): void {
  void timedFetch(`${BASE}/leave`, { ...post({ id, key }), keepalive: true }).catch(() => undefined);
}

export type DeskCaller = { readonly id: string; readonly name: string; readonly status: "waiting" | "air"; readonly muted: boolean };
export type Desk = { readonly live: boolean; readonly open: boolean; readonly callers: readonly DeskCaller[]; readonly seconds: number };

export async function readDesk(signal: AbortSignal): Promise<Desk | null> {
  const body = await bodyOf(sessionFetch(`${BASE}/desk`, { credentials: "same-origin", signal }));
  const callers = field(body, "callers");
  const seconds = field(body, "deskPollSeconds");
  if (!Array.isArray(callers) || typeof seconds !== "number") return null;
  return { live: field(body, "live") === true, open: field(body, "open") === true, callers: callers as DeskCaller[], seconds: Math.max(1, seconds) };
}

export async function deskRequest(action: "take" | "air" | "mute" | "end", body: unknown): Promise<boolean> {
  try {
    return (await sessionFetch(`${BASE}/${action}`, post(body))).ok;
  } catch {
    return false;
  }
}
