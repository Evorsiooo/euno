import { field } from "../../../entities/session/json";
import { send as sendRequest, type Reply } from "../../../entities/http/send";

export type Send = typeof sendRequest;

/** A held lease: the number every command must carry, and how long it lasts from when it was asked for. */
export type Lease = { readonly epoch: number; readonly ttlSeconds: number };

/** `taken`: someone else holds it (or ours ran out). `offline`: no answer, so nothing is known. */
export type LeaseAnswer = { readonly status: "held"; readonly lease: Lease } | { readonly status: "taken" | "offline" | "failed" };

export type CommandAnswer = { readonly status: "ok"; readonly sessionId: string } | { readonly status: "lost" | "refused" | "offline" | "failed" };

export type CommandBody = { readonly type: string; readonly payload: Readonly<Record<string, unknown>> };

const never = () => new AbortController().signal;

function leaseFrom(reply: Reply | null): LeaseAnswer {
  if (reply === null) return { status: "offline" };
  if (reply.status === 409) return { status: "taken" };
  const epoch = field(reply.body, "lease", "epoch");
  const ttlSeconds = field(reply.body, "ttlSeconds");
  if (reply.status !== 200 || typeof epoch !== "number" || typeof ttlSeconds !== "number") return { status: "failed" };
  return { status: "held", lease: { epoch, ttlSeconds } };
}

function commandFrom(reply: Reply | null): CommandAnswer {
  if (reply === null) return { status: "offline" };
  const sessionId = field(reply.body, "sessionId");
  if (reply.status === 200 && typeof sessionId === "string") return { status: "ok", sessionId };
  if (reply.status === 409) return { status: "lost" };
  return { status: reply.status === 400 ? "refused" : "failed" };
}

/** The studio's server calls, one channel. No server text is ever passed on. */
export function studioApi(channelId: string, send: Send = sendRequest) {
  return {
    async acquire(): Promise<LeaseAnswer> {
      return leaseFrom(await send("POST", "/api/studio/lease/acquire", { channelId }, never()));
    },
    async renew(): Promise<LeaseAnswer> {
      return leaseFrom(await send("POST", "/api/studio/lease/renew", { channelId }, never()));
    },
    /** `force` ends another DJ's lease; the server allows it for admins only. */
    async release(force = false): Promise<boolean> {
      const reply = await send("POST", "/api/studio/lease/release", force ? { channelId, force } : { channelId }, never());
      return reply?.status === 200;
    },
    async command(epoch: number, sessionId: string | null, command: CommandBody): Promise<CommandAnswer> {
      const body = { channelId, epoch, ...(sessionId === null ? {} : { sessionId }), command };
      return commandFrom(await send("POST", "/api/studio/command", body, never()));
    },
    /** The session id of the show that is live now, or null. */
    async liveSessionId(): Promise<string | null> {
      const reply = await send("GET", `/api/studio/sync?channelId=${encodeURIComponent(channelId)}`, undefined, never());
      const sessionId = field(reply?.body, "sessionId");
      return reply?.status === 200 && field(reply.body, "live") === true && typeof sessionId === "string" ? sessionId : null;
    },
  };
}

export type StudioApi = ReturnType<typeof studioApi>;
