/**
 * Signing in from outside (ADR 0004 decision 4): a signed token handed over by the station owner's other website, and the
 * round trip to an OAuth or OpenID Connect provider. Both end in the same session cookie as a password sign-in.
 */
import { z } from "zod";
import type { ChannelScope, CrossOriginSsoClaim, ExternalSignInProvider, UserRole } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export interface ExternalAuthRuntime {
  /** Null when the token is not one the other website signed, or sign-in from another site is off. */
  readonly verifyHandoff: (token: string) => Promise<CrossOriginSsoClaim | null>;
  /** Null when no outside provider is set up. */
  readonly provider: ExternalSignInProvider | null;
  readonly redirectUri: string | null;
  readonly attemptSeconds: () => Promise<number>;
  readonly secureCookies: boolean;
  readonly issueSessionCookie: (input: { readonly userId: string; readonly role: UserRole; readonly channels: ChannelScope; readonly maxTtlSeconds?: number }) => Promise<string>;
}

export interface ExternalAuthRouteServices<TBindings> {
  readonly resolveExternalAuth?: (bindings: TBindings) => ExternalAuthRuntime | null;
}

type Resolve<TBindings> = (bindings: TBindings) => ExternalAuthRuntime | null;

const CALLBACK_PATH = "/api/auth/external/callback";

/** `__Host-` stops another address on the same domain from planting the cookie; browsers require https for it. */
const attemptCookieName = (secure: boolean): string => (secure ? "__Host-euno_attempt" : "euno_attempt");

function attemptCookie(value: string, maxAge: number, secure: boolean): string {
  return `${attemptCookieName(secure)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

function readAttempt(request: Request, secure: boolean): { readonly state: string; readonly verifier: string } | null {
  const prefix = `${attemptCookieName(secure)}=`;
  const found = (request.headers.get("cookie") ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  const [state, verifier] = found?.slice(prefix.length).split(".") ?? [];
  return state && verifier ? { state, verifier } : null;
}

const base64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = (): string => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/** A redirect the browser follows. The paths are this app's own; only the provider's address comes from the settings. */
function redirect(location: string, cookies: readonly string[] = []): Response {
  const headers = new Headers({ location, "cache-control": "no-store", "referrer-policy": "no-referrer" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}

const failed = (cookies: readonly string[] = []): Response => redirect("/sign-in?failed=1", cookies);

const redirectUriOf = (runtime: ExternalAuthRuntime, request: Request): string => runtime.redirectUri ?? new URL(CALLBACK_PATH, request.url).toString();

async function start(runtime: ExternalAuthRuntime | null, request: Request): Promise<Response> {
  if (runtime?.provider === null || runtime === null) return failed();
  const state = random();
  const verifier = random();
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const location = await runtime.provider.begin({ redirectUri: redirectUriOf(runtime, request), state, codeChallenge: challenge });
  if (location === null) return failed();
  return redirect(location, [attemptCookie(`${state}.${verifier}`, await runtime.attemptSeconds(), runtime.secureCookies)]);
}

async function finish(runtime: ExternalAuthRuntime | null, request: Request, input: { code?: string | undefined; state?: string | undefined }): Promise<Response> {
  if (runtime?.provider === null || runtime === null) return failed();
  const spent = [attemptCookie("", 0, runtime.secureCookies)];
  const attempt = readAttempt(request, runtime.secureCookies);
  if (attempt === null || input.code === undefined || input.state !== attempt.state) return failed(spent);
  const identity = await runtime.provider.finish({ redirectUri: redirectUriOf(runtime, request), code: input.code, codeVerifier: attempt.verifier });
  if (identity === null) return failed(spent);
  const cookie = await runtime.issueSessionCookie({ userId: `sso:oauth:${identity.subject}`, role: identity.role, channels: { kind: "all" } });
  return redirect("/sign-in?done=1", [...spent, cookie]);
}

function providerRoutes<TBindings>(resolve: Resolve<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/auth/external/start",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.external"),
      inputSchema: z.object({}),
      handler: ({ bindings, request }) => start(resolve(bindings), request),
    }),
    defineRoute({
      method: "GET",
      path: CALLBACK_PATH,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.external"),
      // Providers add fields of their own; only these two are read.
      inputSchema: z.object({ code: z.string().optional(), state: z.string().optional() }),
      handler: ({ bindings, request, input }) => finish(resolve(bindings), request, input),
    }),
  ];
}

export function createExternalAuthRoutes<TBindings>(services?: ExternalAuthRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const resolve: Resolve<TBindings> = (bindings) => services?.resolveExternalAuth?.(bindings) ?? null;
  const handoff = defineRoute<TBindings, "POST", { readonly mode: "public" }, { token: string }>({
    method: "POST",
    path: "/api/auth/sso",
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: routeRateLimit("auth.sso"),
    inputSchema: z.object({ token: z.string().min(1) }).strict(),
    handler: async ({ bindings, input }) => {
      const runtime = resolve(bindings);
      const claim = runtime === null ? null : await runtime.verifyHandoff(input.token);
      if (runtime === null || claim === null) return jsonError(401, "SIGN_IN_FAILED", "Sign-in failed.");
      // The session never outlives the token: the other website decides how long its word holds.
      const maxTtlSeconds = Math.floor((claim.expiresAtUtcMs - Date.now()) / 1_000);
      if (maxTtlSeconds < 1) return jsonError(401, "SIGN_IN_FAILED", "Sign-in failed.");
      const cookie = await runtime.issueSessionCookie({ userId: `sso:${claim.externalSubject}`, role: claim.role, channels: claim.channels, maxTtlSeconds });
      const response = Response.json({ ok: true, user: { username: null, role: claim.role } }, { headers: { "cache-control": "no-store" } });
      response.headers.append("set-cookie", cookie);
      return response;
    },
  });
  return [handoff, ...providerRoutes(resolve)];
}
