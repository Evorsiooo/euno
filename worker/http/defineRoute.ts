import { logError, newReference, REFERENCE_HEADER } from "./log";
import { throughGates, type BotCheck } from "./botCheck";
import type { Context, Hono } from "hono";
import type { z } from "zod";
import type {
  AuditAction,
  AuthVerificationResult,
  RateLimitRequest,
  RateLimitResult,
  SessionPrincipal,
} from "../../platform/contracts";
import { NO_STORED_POLICY, preflightResponse, withCors, type CorsRouteInfo, type HttpPolicy } from "./httpPolicy";
import {
  currentHttpPolicy,
  enforceRateLimit,
  jsonError,
  parseRawInput,
  resolvePrincipal,
  cacheKeyOf,
  botCheckNeeded,
  handedTo,
  bodyCapOf,
  tooLargeAsDeclared,
  storeAnswer,
  storedOrRefused,
  withCacheControlIfNeeded,
} from "./routeSteps";

export { jsonError };

/** Routes made by `defineRoute`, so a module cannot hand in one of its own making that skips the checks. */
const DEFINED = new WeakSet<object>();
export const definedByApp = (route: object): boolean => DEFINED.has(route) && Object.isFrozen(route);

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type AuthPolicy =
  | { readonly mode: "public" }
  | { readonly mode: "required" };

/**
 * `maxRequests` and `windowSeconds` are the route's seed defaults. The admin's saved rate limit for
 * the same `scope` replaces them (`RouteRuntimeDeps.resolveRateLimit`).
 */
export type CoordinatorRateLimitPolicy = {
  readonly mode: "coordinator";
  readonly scope: string;
  readonly maxRequests: number;
  readonly windowSeconds: number;
  /**
   * What to do when the limiter itself cannot answer (for example a coordinator outage).
   * `closed` (the default) refuses the request with a generic 503; `open` lets it through.
   * Use `open` only for routes where refusing every visitor is worse than losing the limit.
   */
  readonly onLimiterFailure?: "closed" | "open";
};

export type CacheableReadRateLimitPolicy = {
  readonly mode: "cacheable-read";
  readonly cacheControl: string;
  /**
   * The query parameters that change this route's answer. Only these (sorted) are part of the
   * cache key, so a caller who adds any other query parameter gets the cached answer. Default: none.
   */
  readonly cacheKeyParams?: readonly string[];
  /**
   * A per-visitor limit counted only when the stored answer is missed, before the handler runs: for a read that
   * does more than read. A stored answer costs nothing. A host with no shared store counts every request.
   */
  readonly onMiss?: CoordinatorRateLimitPolicy;
};

/** A shared store for answers of cacheable public reads, supplied by a host that has one. Must not throw. */
export interface ResponseCache {
  match(key: string): Promise<Response | null>;
  put(key: string, response: Response): Promise<void>;
}

export type RateLimitPolicy<
  TMethod extends HttpMethod,
  TAuth extends AuthPolicy,
> = TMethod extends "GET"
  ? TAuth extends { readonly mode: "public" }
    ? CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy
    : CoordinatorRateLimitPolicy
  : CoordinatorRateLimitPolicy;

export interface RouteAuthContext<TInput> {
  /** On a `required` route this was re-read from the account store; on a `public` route it is the cookie's claim and must not gate access. */
  readonly principal: SessionPrincipal | null;
  readonly input: TInput;
  readonly request: Request;
}

export interface RouteHandlerContext<TBindings, TInput> {
  readonly bindings: TBindings;
  readonly principal: SessionPrincipal | null;
  readonly input: TInput;
  readonly request: Request;
}

export interface RouteDefinition<
  TBindings,
  TMethod extends HttpMethod,
  TAuth extends AuthPolicy,
  TInput,
> {
  readonly method: TMethod;
  readonly path: `/${string}`;
  readonly auth: TAuth;
  readonly authorize: (ctx: RouteAuthContext<TInput>) => boolean | Promise<boolean>;
  readonly rateLimit: RateLimitPolicy<TMethod, TAuth>;
  readonly inputSchema: z.ZodType<TInput>;
  /**
   * Also take an HTML form body, which a standard fixes for some endpoints (OAuth token requests). Only for public
   * routes that trust nothing the browser sends by itself: a form can be posted from any site.
   */
  readonly form?: true;
  /**
   * A public write that asks for the bot check when the admin has switched it on. A function answers whether this request
   * needs one at all; it sees the body before it is validated and is only called while the check is on.
   */
  readonly botCheck?: true | ((ctx: { readonly bindings: TBindings; readonly body: unknown }) => Promise<boolean>);
  /** A larger body than the usual cap, for a signed-in caller only: the most this route takes from them, in bytes. */
  readonly bodyLimit?: (bindings: TBindings, principal: SessionPrincipal) => Promise<number>;
  readonly handler: (ctx: RouteHandlerContext<TBindings, TInput>) => Response | Promise<Response>;
  /**
   * For a public `GET` whose answer needs nothing stored (the server clock): no settings are read (the body cap and the
   * list of allowed sites do not apply to it) and nobody is signed in, even with a cookie.
   */
  readonly noDatabase?: true;
  /**
   * Names the audit entry for this route (ADR 0004). Used only when the route answered below 400
   * and someone was signed in. Return null to record nothing for this request.
   */
  readonly audit?: (ctx: { readonly input: TInput }) => RouteAudit | null;
}

/** What an admin-visible change is called in the audit log. */
export interface RouteAudit {
  readonly action: AuditAction;
  readonly target: string | null;
}

/** Existential wrapper allowing heterogeneous route definitions inside one array. */
export interface RegisteredRoute<TBindings> {
  readonly method: HttpMethod;
  readonly path: `/${string}`;
  readonly auth: AuthPolicy;
  readonly rateLimit: CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy;
  readonly noDatabase?: true;
  /** The route's own role check for a request naming `channelId`, so a test can ask it of every route. */
  readonly admits: (principal: SessionPrincipal | null, channelId: string) => Promise<boolean>;
  readonly dispatch: (
    bindings: TBindings,
    request: Request,
    deps: RouteRuntimeDeps<TBindings>,
    /** The request's reference number, for the log line of a failure. */
    ref?: string,
    /** What the route's own code sees in place of the real bindings and request (modules get less). */
    seenByRoute?: () => { readonly bindings: TBindings; readonly request: Request },
  ) => Promise<Response>;
}

export interface RouteRuntimeDeps<TBindings> {
  readonly authenticate: (
    request: Request,
    bindings: TBindings,
  ) => Promise<AuthVerificationResult>;
  readonly checkRateLimit: (
    request: RateLimitRequest,
    bindings: TBindings,
  ) => Promise<RateLimitResult>;
  /** Returns the admin's saved limit for a route scope, or `seed` when none is saved. Must not throw. */
  readonly resolveRateLimit?: (
    scope: string,
    seed: { readonly maxRequests: number; readonly windowSeconds: number },
  ) => Promise<{ readonly maxRequests: number; readonly windowSeconds: number }>;
  readonly deriveActorKey: (
    request: Request,
    principal: SessionPrincipal | null,
    bindings: TBindings,
  ) => Promise<string>;
  /**
   * The admin's `http` settings (allowed sites, body size cap, preflight cache time). Must not
   * throw: when the settings cannot be read it returns the seed values, which keep the routes
   * closed to other sites. Required, so no host can start without the policy.
   */
  readonly resolveHttpPolicy: () => Promise<HttpPolicy>;
  /**
   * Re-reads the account behind a signed-in principal and returns it with the stored role and
   * channels, or null when the account is gone (the route then answers 401). Runs for every
   * route that requires sign-in, never for public routes. Required: no host can skip it.
   */
  readonly recheckPrincipal: (principal: SessionPrincipal) => Promise<SessionPrincipal | null>;
  /** Optional shared store for cacheable public reads (see `CacheableReadRateLimitPolicy`). Without one, every request runs its handler. */
  readonly responseCache?: ResponseCache | null;
  /**
   * Optional work to start after a route has answered (for example lazy cleanup). It runs
   * after the response where the host allows it, must not throw, and never delays the answer.
   */
  readonly afterRoute?: (event: { readonly path: string; readonly status: number }) => Promise<void>;
  /** The bot check as it applies right now, or null when it is off. Must not throw. */
  readonly botCheck?: () => Promise<BotCheck | null>;
  /** Optional audit sink. Best effort: it must not throw, and a failure never changes the answer. */
  readonly recordAudit?: (principal: SessionPrincipal, audit: RouteAudit) => Promise<void>;
}

/**
 * Secure-by-default route builder (ADR 0005 Lock #3).
 *
 * All Worker HTTP endpoints must be declared through this helper so missing
 * authentication policies, authorization checks, rate limits, or Zod schemas
 * fail TypeScript compilation instead of shipping unguarded endpoints.
 */
export function defineRoute<
  TBindings,
  TMethod extends HttpMethod,
  TAuth extends AuthPolicy,
  TInput,
>(
  definition: RouteDefinition<TBindings, TMethod, TAuth, TInput>,
): RegisteredRoute<TBindings> {
  const route: RegisteredRoute<TBindings> = {
    method: definition.method,
    path: definition.path,
    auth: definition.auth,
    rateLimit: definition.rateLimit,
    ...(definition.noDatabase === undefined ? {} : { noDatabase: definition.noDatabase }),
    admits: async (principal, channelId) =>
      definition.authorize({ principal, input: { channelId } as TInput, request: new Request("http://localhost/") }),
    dispatch: async (bindings, request, deps, ref = newReference(), seenByRoute) => {
      try {
        // The body cap is checked first: an oversized request costs nothing else.
        const { policy, who } = await readFor(definition, deps);
        if (tooLargeAsDeclared(definition, request, policy.maxBodyBytes)) {
          return jsonError(413, "PAYLOAD_TOO_LARGE", "Request too large");
        }
        const principal = await who(request, bindings, definition.auth.mode);

        if (definition.auth.mode === "required" && principal === null) {
          return jsonError(401, "UNAUTHORIZED", "Authentication required");
        }

        const seen = handedTo(seenByRoute, bindings, request);
        const turnedAway = await throughGates(
          request,
          definition.botCheck === undefined ? undefined : deps.botCheck,
          () => enforceRateLimit(definition.rateLimit, request, principal, bindings, deps),
          () => deps.deriveActorKey(request, principal, bindings),
          botCheckNeeded(definition.botCheck, seen.bindings, request, policy.maxBodyBytes),
        );
        if (turnedAway !== null) {
          return turnedAway;
        }

        const cap = await bodyCapOf(definition.bodyLimit, bindings, principal, policy.maxBodyBytes);
        const rawInput = await parseRawInput(definition.method, request, cap, definition.form);
        if (!rawInput.ok) {
          return jsonError(rawInput.status, rawInput.code, rawInput.message);
        }

        const validated = definition.inputSchema.safeParse(rawInput.data);
        if (!validated.success) {
          return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
        }

        const authorized = await definition.authorize({
          principal,
          input: validated.data,
          request: seen.request,
        });
        if (!authorized) {
          return jsonError(403, "FORBIDDEN", "Insufficient permissions");
        }

        const cacheKey = cacheKeyOf(definition.rateLimit, request);
        const ready = await storedOrRefused(cacheKey, definition.rateLimit, request, principal, bindings, deps);
        if (ready !== null) return ready;

        const response = await definition.handler({
          bindings: seen.bindings,
          principal,
          input: validated.data,
          request: seen.request,
        });
        await auditChange(definition, deps, principal, validated.data, response.status);
        const answer = withCacheControlIfNeeded(response, definition.rateLimit);
        await storeAnswer(deps, cacheKey, answer);
        return answer;
      } catch (error) {
        logError("route_dispatch_error", error, { method: definition.method, path: definition.path, ref });
        return jsonError(500, "INTERNAL_ERROR", "An unexpected error occurred", { [REFERENCE_HEADER]: ref });
      }
    },
  };
  DEFINED.add(route);
  return Object.freeze(route);
}

/** Records the change in the audit log. Never throws: the answer to the admin does not depend on it. */
async function auditChange<TBindings, TInput>(
  definition: { readonly audit?: (ctx: { readonly input: TInput }) => RouteAudit | null },
  deps: RouteRuntimeDeps<TBindings>,
  principal: SessionPrincipal | null,
  input: TInput,
  status: number,
): Promise<void> {
  if (definition.audit === undefined || deps.recordAudit === undefined || principal === null || status >= 400) return;
  try {
    const audit = definition.audit({ input });
    if (audit !== null) await deps.recordAudit(principal, audit);
  } catch (error) {
    logError("audit_error", error);
  }
}

/** Runs `task` after the response where the host allows it (Workers `waitUntil`), else just lets it run. */
function runInBackground(c: Context, task: Promise<void>): void {
  try {
    c.executionCtx.waitUntil(task);
  } catch {
    // This host has no execution context; the task is already running and is not awaited.
    task.catch(() => undefined);
  }
}

/** Starts the after-route work without ever changing the answer, even if the hook throws at once. */
function startAfterRoute(
  c: Context,
  afterRoute: NonNullable<RouteRuntimeDeps<never>["afterRoute"]>,
  event: { readonly path: string; readonly status: number },
): void {
  try {
    runInBackground(c, afterRoute(event));
  } catch (error) {
    logError("after_route_error", error);
  }
}

/** A failed request gets a reference number that a visitor can quote, and a log line that carries it. */
function named(response: Response, route: { readonly method: string; readonly path: string }, ref: string): Response {
  if (response.status < 500) return response;
  logError("request_failed", undefined, { method: route.method, path: route.path, status: response.status, ref });
  const headers = new Headers(response.headers);
  headers.set(REFERENCE_HEADER, ref);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** The `http` settings and the sign-in check for a route, or neither when it must not read the database. */
async function readFor<TBindings>(route: CorsRouteInfo & { readonly noDatabase?: true }, deps: RouteRuntimeDeps<TBindings>) {
  if (route.noDatabase === true) {
    return { policy: NO_STORED_POLICY, who: (): Promise<null> => Promise.resolve(null) };
  }
  return {
    policy: await currentHttpPolicy(deps, route),
    who: (request: Request, bindings: TBindings, mode: AuthPolicy["mode"]) => resolvePrincipal(request, bindings, mode, deps),
  };
}

/** Same as `currentHttpPolicy`, but a failing reader gives the closed policy (no other site allowed). */
async function safeHttpPolicy<TBindings>(deps: RouteRuntimeDeps<TBindings>, route?: CorsRouteInfo): Promise<HttpPolicy> {
  try {
    return await currentHttpPolicy(deps, route);
  } catch {
    // Only the empty allow-list matters here: this policy is used for response headers, never for the body cap.
    return NO_STORED_POLICY;
  }
}

/**
 * Mounts typed routes onto a Hono app. This is the sole file permitted to call
 * Hono route registration methods directly.
 */
export function registerRoutes<TBindings extends object>(
  app: Hono<{ Bindings: TBindings }>,
  routes: readonly RegisteredRoute<TBindings>[],
  deps: RouteRuntimeDeps<TBindings>,
): void {
  const seen = new Set<string>();
  const byPath = new Map<string, RegisteredRoute<TBindings>[]>();
  for (const route of routes) {
    const key = `${route.method} ${route.path}`;
    if (seen.has(key)) {
      throw new Error(`Duplicate route registration: ${key}`);
    }
    seen.add(key);
    byPath.set(route.path, [...(byPath.get(route.path) ?? []), route]);

    app.on(route.method, route.path, async (c) => {
      const ref = newReference();
      const response = named(await route.dispatch(c.env, c.req.raw, deps, ref), route, ref);
      const withHeaders = withCors(response, route, c.req.header("origin") ?? null, await safeHttpPolicy(deps, route));
      if (deps.afterRoute !== undefined) {
        startAfterRoute(c, deps.afterRoute, { path: route.path, status: withHeaders.status });
      }
      return withHeaders;
    });
  }
  // One preflight answer per path, for the methods registered on it.
  for (const [path, onPath] of byPath) {
    app.on("OPTIONS", path, async (c) =>
      preflightResponse(
        onPath,
        c.req.header("origin") ?? null,
        c.req.header("access-control-request-method") ?? null,
        await safeHttpPolicy(deps),
      ),
    );
  }
}
