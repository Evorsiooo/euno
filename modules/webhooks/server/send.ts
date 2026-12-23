/**
 * One message to one address. Discord's webhook takes a JSON body and answers 204, or 429 with `Retry-After`
 * (https://docs.discord.com/developers/resources/webhook and .../topics/rate-limits, read 2026-12-23). Other
 * addresses get the same kind of request, signed so they can tell it came from this station.
 */
import type { Address } from "./store";

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface Sent {
  readonly ok: boolean;
  /** The status answered, or 0 when nothing answered. */
  readonly status: number;
  /** How long the address asked to be left alone, in milliseconds. */
  readonly retryAfterMs: number;
}

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** `HMAC-SHA256(secret, "<timestamp>.<body>")`, in hex. */
export async function sign(secret: string, timestamp: string, body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`)));
}

export async function send(fetcher: Fetcher, address: Address, event: string, body: string, timeoutMs: number, nowUtcMs: number): Promise<Sent> {
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "Euno-webhooks" };
  if (address.kind === "json") {
    const timestamp = String(Math.floor(nowUtcMs / 1_000));
    headers["x-euno-event"] = event;
    headers["x-euno-timestamp"] = timestamp;
    headers["x-euno-signature"] = `sha256=${await sign(address.secret, timestamp, body)}`;
  }
  try {
    // A redirect is not followed: it could point anywhere.
    const response = await fetcher(address.url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    await response.body?.cancel().catch(() => undefined);
    const wait = Number(response.headers.get("retry-after"));
    return { ok: response.status >= 200 && response.status < 300, status: response.status, retryAfterMs: Number.isFinite(wait) && wait > 0 ? wait * 1_000 : 0 };
  } catch {
    return { ok: false, status: 0, retryAfterMs: 0 };
  }
}
