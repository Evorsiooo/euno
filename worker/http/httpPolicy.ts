/**
 * Cross-origin (CORS) and request size policy, shared by every route and every host
 * (ADR 0004, decision 5). The numbers and the allow-list come from the admin `http`
 * settings; this file holds no value of its own.
 */
import type { AuthPolicy, HttpMethod } from "./defineRoute";

/** The `http` settings: allowed sites, body size cap, preflight cache time. */
export interface HttpPolicy {
  readonly allowedOrigins: readonly string[];
  readonly maxBodyBytes: number;
  readonly preflightMaxAgeSeconds: number;
}

/** What the shared route code needs to know about a route to answer cross-origin requests. */
export interface CorsRouteInfo {
  readonly method: HttpMethod;
  readonly auth: AuthPolicy;
}

/** Headers a cross-origin caller may send: the bearer token and JSON bodies. */
const ALLOWED_REQUEST_HEADERS = "authorization, content-type";
/** Response headers a cross-origin caller may read (the rate-limit wait). */
const EXPOSED_RESPONSE_HEADERS = "retry-after";

/** Stands in where the answer does not depend on the admin's values, so they are not read (`/api/clock` stays free of database work). */
export const NO_STORED_POLICY: HttpPolicy = { allowedOrigins: [], maxBodyBytes: 0, preflightMaxAgeSeconds: 0 };

/** Public read routes answer every site. Everything else answers only the allow-list. */
export function answersEverySite(route: CorsRouteInfo): boolean {
  return route.method === "GET" && route.auth.mode === "public";
}

/**
 * The CORS headers for one answer, or an empty object when the browser should be refused.
 * Cookies are never shared cross-origin: `Access-Control-Allow-Credentials` is never sent.
 */
export function corsHeaders(route: CorsRouteInfo, origin: string | null, policy: HttpPolicy): Record<string, string> {
  if (answersEverySite(route)) {
    return { "access-control-allow-origin": "*", "access-control-expose-headers": EXPOSED_RESPONSE_HEADERS };
  }
  if (origin !== null && policy.allowedOrigins.includes(origin)) {
    return {
      "access-control-allow-origin": origin,
      "access-control-expose-headers": EXPOSED_RESPONSE_HEADERS,
      vary: "Origin",
    };
  }
  return { vary: "Origin" };
}

/** Adds the CORS headers to a response, keeping what it already has (`Vary` values are merged). */
export function withCors(response: Response, route: CorsRouteInfo, origin: string | null, policy: HttpPolicy): Response {
  const extra = corsHeaders(route, origin, policy);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(extra)) {
    if (name === "vary") {
      const existing = headers.get("vary");
      headers.set("vary", existing === null || /(^|,\s*)origin(\s*,|$)/i.test(existing) ? (existing ?? value) : `${existing}, Origin`);
    } else {
      headers.set(name, value);
    }
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** The answer to an `OPTIONS` preflight for the route a browser says it is about to call. */
export function preflightResponse(
  routes: readonly CorsRouteInfo[],
  origin: string | null,
  requestedMethod: string | null,
  policy: HttpPolicy,
): Response {
  const route = routes.find((r) => r.method === requestedMethod?.toUpperCase());
  const headers = new Headers({ vary: "Origin" });
  if (route !== undefined && origin !== null) {
    const granted = corsHeaders(route, origin, policy);
    if (granted["access-control-allow-origin"] !== undefined) {
      headers.set("access-control-allow-origin", granted["access-control-allow-origin"]);
      headers.set("access-control-allow-methods", route.method);
      headers.set("access-control-allow-headers", ALLOWED_REQUEST_HEADERS);
      headers.set("access-control-max-age", String(policy.preflightMaxAgeSeconds));
    }
  }
  // A refused site gets the same plain empty answer; the browser blocks the real request.
  return new Response(null, { status: 204, headers });
}

export type BodyReadResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: "too_large" };

/** True when the declared size already exceeds the cap. A missing or malformed header is not trusted either way. */
export function declaredBodyTooLarge(method: string, request: Request, maxBytes: number): boolean {
  if (method === "GET" || method === "DELETE") {
    return false;
  }
  const declared = request.headers.get("content-length");
  if (declared === null || !/^\d+$/.test(declared)) {
    return false;
  }
  return Number(declared) > maxBytes;
}

/**
 * Reads the body as text but stops, without buffering the rest, once it passes `maxBytes`.
 * This also covers a `Content-Length` that understates the body.
 */
export async function readBodyWithCap(request: Request, maxBytes: number): Promise<BodyReadResult> {
  if (request.body === null) {
    return { ok: true, text: "" };
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false, reason: "too_large" };
    }
    text += decoder.decode(value, { stream: true });
  }
  return { ok: true, text: text + decoder.decode() };
}
