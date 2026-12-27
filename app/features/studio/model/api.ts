import { field } from "../../../entities/session/json";
import { send as sendRequest, type Reply } from "../../../entities/http/send";

export type Send = typeof sendRequest;

/** A held lease: the number every command must carry, and how long it lasts from when it was asked for. */
export type Lease = { readonly epoch: number; readonly ttlSeconds: number };

/** `taken`: someone else holds it (or ours ran out). `offline`: no answer, so nothing is known. */
export type LeaseAnswer =
  | { readonly status: "held"; readonly lease: Lease }
  /** `holderName` is sent to admins only. */
  | { readonly status: "taken"; readonly holderName: string | null }
  /** Outside this DJ's time slot. */
  | { readonly status: "offline" | "failed" | "unscheduled" };

export type CommandAnswer = { readonly status: "ok"; readonly sessionId: string } | { readonly status: "lost" | "state" | "refused" | "offline" | "failed" };

export type CommandBody = { readonly type: string; readonly payload: Readonly<Record<string, unknown>> };

const never = () => new AbortController().signal;

/** A request that gives up after `timeoutMs`, so a silent network cannot freeze the show. */
async function within(send: Send, timeoutMs: number, path: string, body: unknown): Promise<Reply | null> {
  const signal = AbortSignal.timeout(Math.floor(timeoutMs));
  return send("POST", path, body, signal).catch(() => null);
}

function leaseFrom(reply: Reply | null): LeaseAnswer {
  if (reply === null) return { status: "offline" };
  if (reply.status === 409) {
    const name = field(reply.body, "holderName");
    return { status: "taken", holderName: typeof name === "string" ? name : null };
  }
  if (reply.status === 403 && field(reply.body, "error", "code") === "NOT_SCHEDULED") return { status: "unscheduled" };
  const epoch = field(reply.body, "lease", "epoch");
  const ttlSeconds = field(reply.body, "ttlSeconds");
  if (reply.status !== 200 || typeof epoch !== "number" || typeof ttlSeconds !== "number") return { status: "failed" };
  return { status: "held", lease: { epoch, ttlSeconds } };
}

function commandFrom(reply: Reply | null): CommandAnswer {
  if (reply === null) return { status: "offline" };
  const sessionId = field(reply.body, "sessionId");
  if (reply.status === 200 && typeof sessionId === "string") return { status: "ok", sessionId };
  if (reply.status === 409) return { status: field(reply.body, "error", "code") === "STUDIO_STATE" ? "state" : "lost" };
  return { status: reply.status === 400 ? "refused" : "failed" };
}

/** The studio's server calls, one channel. No server text is ever passed on. */
export function studioApi(channelId: string, send: Send = sendRequest) {
  return {
    async acquire(): Promise<LeaseAnswer> {
      return leaseFrom(await send("POST", "/api/studio/lease/acquire", { channelId }, never()));
    },
    async renew(timeoutMs: number): Promise<LeaseAnswer> {
      return leaseFrom(await within(send, timeoutMs, "/api/studio/lease/renew", { channelId }));
    },
    /** `force` ends another DJ's lease; the server allows it for admins only. */
    async release(force = false): Promise<boolean> {
      const reply = await send("POST", "/api/studio/lease/release", force ? { channelId, force } : { channelId }, never());
      return reply?.status === 200;
    },
    async command(epoch: number, sessionId: string | null, command: CommandBody, timeoutMs: number): Promise<CommandAnswer> {
      const body = { channelId, epoch, ...(sessionId === null ? {} : { sessionId }), command };
      return commandFrom(await within(send, timeoutMs, "/api/studio/command", body));
    },
    /** The public picture of the show, or null when it cannot be read. */
    async sync(): Promise<unknown> {
      const reply = await send("GET", `/api/studio/sync?channelId=${encodeURIComponent(channelId)}`, undefined, never());
      return reply?.status === 200 ? reply.body : null;
    },
    /** The session id of the show that is live now, null when none is, undefined when the server did not answer. */
    async liveSessionId(): Promise<string | null | undefined> {
      const reply = await send("GET", `/api/studio/sync?channelId=${encodeURIComponent(channelId)}`, undefined, never());
      if (reply?.status !== 200) return undefined;
      const sessionId = field(reply.body, "sessionId");
      return field(reply.body, "live") === true && typeof sessionId === "string" ? sessionId : null;
    },
  };
}

export type StudioApi = ReturnType<typeof studioApi>;
