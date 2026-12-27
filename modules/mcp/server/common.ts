import { permissionsForRole, sha256Hex } from "../../../platform/contracts";
import type { ModuleContext } from "../../serverTypes";
import { mcpSettings } from "./settings";
import { dropGrant, type Grant } from "./store";

/** A connection is not narrowed: it may do what the account's role allows at the time of each request. */
export const EVERY_RIGHT = permissionsForRole("admin");

export const noStore = { headers: { "cache-control": "no-store" } };

/** An error in the shape OAuth fixes (RFC 6749 section 5.2). */
export const oauthError = (error: string, status = 400): Response => Response.json({ error }, { status, ...noStore });

export const randomToken = (): string => [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export const hashOf = (value: string): Promise<string> => sha256Hex(value);

/** PKCE S256: the challenge is the base64url form of the verifier's SHA-256. */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Where the station is, as AI apps see it: the admin's address when saved, else the one this request used. */
export async function originOf(context: ModuleContext, request: Request): Promise<string> {
  const { publicUrl } = await context.readSettings(mcpSettings);
  try {
    if (publicUrl !== "") return new URL(publicUrl).origin;
  } catch {
    // A mistyped address falls back to the request's own.
  }
  return new URL(request.url).origin;
}

/** A new password ends what was allowed under the old one. False: the connection was dropped. */
export async function stillAllowed(context: ModuleContext, grant: Grant): Promise<boolean> {
  if ((await context.passwordStamp(grant.userId)) === grant.passwordStamp) return true;
  await dropGrant(context.database, grant.id);
  return false;
}
