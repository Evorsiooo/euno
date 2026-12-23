/**
 * Who is asking to connect. An app is known either because it asked to be remembered (dynamic client
 * registration), or because its id is an `https` address that describes it (Client ID Metadata Document,
 * MCP authorization spec 2026-07-28, read 2026-12-23).
 */
import { privateHost } from "../../../core/net/privateHost";
import type { Database } from "../../../platform/contracts";
import type { McpRules } from "./settings";
import { findClient, type Client } from "./store";

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
/** Addresses that would run or read something in the browser instead of going back to an app. */
const FORBIDDEN_SCHEMES = new Set(["javascript:", "data:", "file:", "blob:", "vbscript:", "about:", "ws:", "wss:", "ftp:"]);

/** `https`, `http` on this machine only, or an app's own scheme. No fragment (OAuth 2.1). */
export function allowedRedirect(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash !== "" || url.username !== "" || url.password !== "") return false;
  if (url.protocol === "http:") return LOOPBACK.has(url.hostname);
  return !FORBIDDEN_SCHEMES.has(url.protocol);
}

/** An app on this machine picks a new port each time, so the port of a loopback address is not compared. */
export function redirectMatches(registered: readonly string[], asked: string): boolean {
  if (!allowedRedirect(asked)) return false;
  const portless = (value: string): string => {
    const url = new URL(value);
    if (url.protocol === "http:" && LOOPBACK.has(url.hostname)) url.port = "";
    return url.href;
  };
  return registered.some((entry) => allowedRedirect(entry) && portless(entry) === portless(asked));
}

/** Stops reading at the cap, so a huge answer costs no more than a small one. */
async function textUpTo(response: Response, max: number): Promise<string | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

const isDocumentId = (id: string): boolean => {
  try {
    const url = new URL(id);
    return url.protocol === "https:" && url.pathname !== "/" && url.hash === "" && url.username === "" && url.password === "" && !privateHost(url.hostname);
  } catch {
    return false;
  }
};

/** The fields a description must have. The id inside must be the address it was read from. */
export function fromDocument(id: string, body: unknown): Client | null {
  if (typeof body !== "object" || body === null) return null;
  const { client_id: own, client_name: name, redirect_uris: uris } = body as Record<string, unknown>;
  if (own !== id || typeof name !== "string" || name.trim() === "" || !Array.isArray(uris)) return null;
  const redirectUris = uris.filter((uri): uri is string => typeof uri === "string" && uri.length <= 500);
  return redirectUris.length === 0 || redirectUris.length > 20 ? null : { id, name: name.slice(0, 100), redirectUris };
}

async function readDocument(id: string, rules: McpRules, fetcher: Fetcher): Promise<Client | null> {
  try {
    // A redirect is not followed: it could lead somewhere the check above never saw.
    const response = await fetcher(id, { redirect: "manual", headers: { accept: "application/json" }, signal: AbortSignal.timeout(rules.fetchSeconds * 1_000) });
    if (response.status !== 200) return null;
    const text = await textUpTo(response, rules.fetchMaxBytes);
    return text === null ? null : fromDocument(id, JSON.parse(text));
  } catch {
    return null;
  }
}

export function knownClient(database: Database, id: string, rules: McpRules, fetcher: Fetcher): Promise<Client | null> {
  return isDocumentId(id) ? readDocument(id, rules, fetcher) : findClient(database, id);
}
