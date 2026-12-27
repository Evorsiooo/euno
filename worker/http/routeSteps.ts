import { declaredBodyTooLarge } from "./httpPolicy";
/**
 * The steps `defineRoute` runs around every handler: error answers, input parsing with the body
 * cap, the rate limit and cache headers. Kept apart so `defineRoute.ts` stays small.
 */
import type { SessionPrincipal } from "../../platform/contracts";
import type {
  CacheableReadRateLimitPolicy,
  CoordinatorRateLimitPolicy,
  HttpMethod,
  RouteRuntimeDeps,
} from "./defineRoute";
import { answersEverySite, NO_STORED_POLICY, readBodyWithCap, type CorsRouteInfo, type HttpPolicy } from "./httpPolicy";

/** The one error answer shape. `extraBody` adds sibling fields next to `error` (for example a sanitized lease). */
export function jsonError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: HeadersInit,
  extraBody?: Readonly<Record<string, unknown>>,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ ...extraBody, ok: false, error: { code, message } }), {
    status,
    headers,
  });
}

export type RawInputParseResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly status: 400 | 413 | 415; readonly code: string; readonly message: string };

export async function parseRawInput(method: HttpMethod, request: Request, maxBodyBytes: number, form?: boolean): Promise<RawInputParseResult> {
  if (method === "GET" || method === "DELETE") {
    const url = new URL(request.url);
    const query: Record<string, string> = {};
    // Null prototype ensures keys like "__proto__" or "constructor" remain inert own properties.
    Reflect.setPrototypeOf(query, null);
    for (const [key, value] of url.searchParams.entries()) {
      query[key] = value;
    }
    return { ok: true, data: query };
  }

  const body = await readBodyWithCap(request, maxBodyBytes);
  if (!body.ok) {
    return { ok: false, status: 413, code: "PAYLOAD_TOO_LARGE", message: "Request too large" };
  }
  const rawBody = body.text;
  if (rawBody.trim() === "") {
    return { ok: true, data: {} };
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (form === true && contentType.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
    return { ok: true, data: Object.fromEntries(new URLSearchParams(rawBody)) };
  }
  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      ok: false,
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "Content-Type must be application/json",
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawBody);
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_INPUT",
      message: "Malformed JSON request body",
    };
  }
}

export async function enforceRateLimit<TBindings>(
  policy: CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy,
  request: Request,
  principal: SessionPrincipal | null,
  bindings: TBindings,
  deps: RouteRuntimeDeps<TBindings>,
): Promise<Response | null> {
  if (policy.mode !== "coordinator") {
    return null;
  }
  let limit;
  try {
    // Working out who is asking and which limit applies are part of limiting: a failure there counts the same.
    const actorKey = await deps.deriveActorKey(request, principal, bindings);
    const effective = (await deps.resolveRateLimit?.(policy.scope, policy)) ?? policy;
    limit = await deps.checkRateLimit(
      {
        key: `route:${policy.scope}:actor:${actorKey}`,
        maxRequests: effective.maxRequests,
        windowSeconds: effective.windowSeconds,
      },
      bindings,
    );
  } catch {
    // The limiter is down. The caller sees a generic answer either way; no detail is logged with the visitor's address.
    return policy.onLimiterFailure === "open" ? null : jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
  }
  if (limit.allowed) {
    return null;
  }
  const retryAfterSec = Math.max(1, Math.ceil((limit.resetAtUtcMs - Date.now()) / 1_000));
  return jsonError(429, "RATE_LIMITED", "Too many requests", {
    "retry-after": String(retryAfterSec),
  });
}

export function withCacheControlIfNeeded(
  response: Response,
  policy: CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy,
): Response {
  if (policy.mode !== "cacheable-read" || !response.ok || response.headers.has("cache-control")) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("cache-control", policy.cacheControl);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}


/** The current `http` policy. `resolveHttpPolicy` must not throw; if it does, the caller answers with a generic 500. */
export function currentHttpPolicy<TBindings>(deps: RouteRuntimeDeps<TBindings>, route?: CorsRouteInfo): Promise<HttpPolicy> {
  return route !== undefined && answersEverySite(route) ? Promise.resolve(NO_STORED_POLICY) : deps.resolveHttpPolicy();
}

/**
 * The signed-in caller for this request: the verified principal, re-read from the account store
 * when the route requires sign-in (null if the account is gone), or null for an anonymous caller.
 */
export async function resolvePrincipal<TBindings>(
  request: Request,
  bindings: TBindings,
  authMode: "public" | "required",
  deps: RouteRuntimeDeps<TBindings>,
): Promise<SessionPrincipal | null> {
  const authResult = await deps.authenticate(request, bindings);
  const signedIn = authResult.authenticated ? authResult.principal : null;
  return signedIn !== null && authMode === "required" ? deps.recheckPrincipal(signedIn) : signedIn;
}

/**
 * The cache key of a public cacheable read: the path plus only the query parameters the route
 * declares in `cacheKeyParams`, sorted. Any other query parameter is ignored, so adding a random
 * one cannot miss the cache. `null` for routes that are not cacheable reads or that must not be
 * stored (`no-store`).
 */
export function cacheKeyOf(
  policy: CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy,
  request: Request,
): string | null {
  if (policy.mode !== "cacheable-read" || policy.cacheControl.includes("no-store")) {
    return null;
  }
  const url = new URL(request.url);
  const declared = [...(policy.cacheKeyParams ?? [])].sort();
  const query = declared.flatMap((name) => url.searchParams.getAll(name).map((v) => `${encodeURIComponent(name)}=${encodeURIComponent(v)}`));
  return `${url.origin}${url.pathname}${query.length === 0 ? "" : `?${query.join("&")}`}`;
}

/** Only a successful answer that allows caching and sets no cookie is stored. (The route type already limits cacheable reads to public GET routes.) */
export function isCacheable(response: Response): boolean {
  const control = response.headers.get("cache-control") ?? "";
  return response.ok && control !== "" && !control.includes("no-store") && !control.includes("private") && !response.headers.has("set-cookie");
}

/** The stored answer for `key`, or null (no key, no store, nothing stored, or a store that failed). */
async function cachedAnswer<TBindings>(deps: RouteRuntimeDeps<TBindings>, key: string | null): Promise<Response | null> {
  if (key === null || !deps.responseCache) return null;
  return deps.responseCache.match(key).catch(() => null);
}

/**
 * What to answer without running the handler: the stored answer, or else the refusal of a visitor over the route's
 * miss limit. Null when the handler should run.
 *
 * An admin or DJ that asks past its own stored copy (`Cache-Control: no-cache`, as a screen does after saving) is
 * not given the stored answer either, so it sees what it saved; the new answer then replaces the stored one.
 */
export async function storedOrRefused<TBindings>(
  key: string | null,
  policy: CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy,
  request: Request,
  principal: SessionPrincipal | null,
  bindings: TBindings,
  deps: RouteRuntimeDeps<TBindings>,
): Promise<Response | null> {
  const asksFresh = (principal?.role === "admin" || principal?.role === "dj") && (request.headers.get("cache-control")?.includes("no-cache") ?? false);
  const hit = asksFresh ? null : await cachedAnswer(deps, key);
  if (hit !== null || policy.mode !== "cacheable-read" || policy.onMiss === undefined) return hit;
  return enforceRateLimit(policy.onMiss, request, principal, bindings, deps);
}

/** Stores a cacheable answer under `key`. A store that fails only costs a miss next time. */
export async function storeAnswer<TBindings>(deps: RouteRuntimeDeps<TBindings>, key: string | null, answer: Response): Promise<void> {
  if (key === null || !deps.responseCache || !isCacheable(answer)) return;
  await deps.responseCache.put(key, answer.clone()).catch(() => undefined);
}

/** What the route's own code is handed: the real bindings and request, unless the caller stands something in. */
export function handedTo<TBindings>(seen: (() => { readonly bindings: TBindings; readonly request: Request }) | undefined, bindings: TBindings, request: Request) {
  return seen === undefined ? { bindings, request } : seen();
}

/** A route with its own larger cap is measured later, once the caller is known. */
export function tooLargeAsDeclared(route: { readonly method: HttpMethod; readonly bodyLimit?: unknown }, request: Request, usual: number): boolean {
  return route.bodyLimit === undefined && declaredBodyTooLarge(route.method, request, usual);
}

/** The usual cap, or a route's own larger one for somebody signed in. */
export async function bodyCapOf<TBindings>(own: ((bindings: TBindings, principal: SessionPrincipal) => Promise<number>) | undefined, bindings: TBindings, principal: SessionPrincipal | null, usual: number): Promise<number> {
  return own === undefined || principal === null ? usual : Math.max(usual, await own(bindings, principal));
}

/** Reads a copy of the body, under the same size cap, for a route that decides from it whether a check is needed. */
export function botCheckNeeded<TBindings>(
  rule: true | ((ctx: { readonly bindings: TBindings; readonly body: unknown }) => Promise<boolean>) | undefined,
  bindings: TBindings,
  request: Request,
  maxBodyBytes: number,
): (() => Promise<boolean>) | undefined {
  if (typeof rule !== "function") return undefined;
  return async () => {
    const raw = await parseRawInput("POST", request.clone() as Request, maxBodyBytes);
    return rule({ bindings, body: raw.ok ? raw.data : undefined });
  };
}
