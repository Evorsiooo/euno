import type { Context, Hono } from "hono";
import type { z } from "zod";
import type {
  AuthVerificationResult,
  RateLimitRequest,
  RateLimitResult,
  SessionPrincipal,
} from "../../platform/contracts";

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
};

export type CacheableReadRateLimitPolicy = {
  readonly mode: "cacheable-read";
  readonly cacheControl: string;
};

export type RateLimitPolicy<
  TMethod extends HttpMethod,
  TAuth extends AuthPolicy,
> = TMethod extends "GET"
  ? TAuth extends { readonly mode: "public" }
    ? CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy
    : CoordinatorRateLimitPolicy
  : CoordinatorRateLimitPolicy;

export interface RouteAuthContext<TInput> {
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
  readonly handler: (ctx: RouteHandlerContext<TBindings, TInput>) => Response | Promise<Response>;
}

/** Existential wrapper allowing heterogeneous route definitions inside one array. */
export interface RegisteredRoute<TBindings> {
  readonly method: HttpMethod;
  readonly path: `/${string}`;
  readonly auth: AuthPolicy;
  readonly rateLimit: CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy;
  readonly dispatch: (
    bindings: TBindings,
    request: Request,
    deps: RouteRuntimeDeps<TBindings>,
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
   * Optional work to start after a route has answered (for example lazy cleanup). It runs
   * after the response where the host allows it, must not throw, and never delays the answer.
   */
  readonly afterRoute?: (event: { readonly path: string; readonly status: number }) => Promise<void>;
}

export function jsonError(status: number, code: string, message: string, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), {
    status,
    headers,
  });
}

type RawInputParseResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly status: 400 | 415; readonly code: string; readonly message: string };

async function parseRawInput(method: HttpMethod, request: Request): Promise<RawInputParseResult> {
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

  const rawBody = await request.text();
  if (rawBody.trim() === "") {
    return { ok: true, data: {} };
  }

  const contentType = request.headers.get("content-type") ?? "";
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

async function enforceRateLimit<TBindings>(
  policy: CoordinatorRateLimitPolicy | CacheableReadRateLimitPolicy,
  request: Request,
  principal: SessionPrincipal | null,
  bindings: TBindings,
  deps: RouteRuntimeDeps<TBindings>,
): Promise<Response | null> {
  if (policy.mode !== "coordinator") {
    return null;
  }
  const actorKey = await deps.deriveActorKey(request, principal, bindings);
  const effective = (await deps.resolveRateLimit?.(policy.scope, policy)) ?? policy;
  const limit = await deps.checkRateLimit(
    {
      key: `route:${policy.scope}:actor:${actorKey}`,
      maxRequests: effective.maxRequests,
      windowSeconds: effective.windowSeconds,
    },
    bindings,
  );
  if (limit.allowed) {
    return null;
  }
  const retryAfterSec = Math.max(1, Math.ceil((limit.resetAtUtcMs - Date.now()) / 1_000));
  return jsonError(429, "RATE_LIMITED", "Too many requests", {
    "retry-after": String(retryAfterSec),
  });
}

function withCacheControlIfNeeded(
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
  return {
    method: definition.method,
    path: definition.path,
    auth: definition.auth,
    rateLimit: definition.rateLimit,
    dispatch: async (bindings, request, deps) => {
      try {
        const authResult = await deps.authenticate(request, bindings);
        const principal = authResult.authenticated ? authResult.principal : null;

        if (definition.auth.mode === "required" && principal === null) {
          return jsonError(401, "UNAUTHORIZED", "Authentication required");
        }

        const rateLimited = await enforceRateLimit(
          definition.rateLimit,
          request,
          principal,
          bindings,
          deps,
        );
        if (rateLimited !== null) {
          return rateLimited;
        }

        const rawInput = await parseRawInput(definition.method, request);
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
          request,
        });
        if (!authorized) {
          return jsonError(403, "FORBIDDEN", "Insufficient permissions");
        }

        const response = await definition.handler({
          bindings,
          principal,
          input: validated.data,
          request,
        });
        return withCacheControlIfNeeded(response, definition.rateLimit);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "route_dispatch_error",
            method: definition.method,
            path: definition.path,
            error: error instanceof Error ? error.message : "unknown_error",
          }),
        );
        return jsonError(500, "INTERNAL_ERROR", "An unexpected error occurred");
      }
    },
  };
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
    console.error(JSON.stringify({ event: "after_route_error", error: error instanceof Error ? error.message : "unknown_error" }));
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
  for (const route of routes) {
    const key = `${route.method} ${route.path}`;
    if (seen.has(key)) {
      throw new Error(`Duplicate route registration: ${key}`);
    }
    seen.add(key);

    app.on(route.method, route.path, async (c) => {
      const response = await route.dispatch(c.env, c.req.raw, deps);
      if (deps.afterRoute !== undefined) {
        startAfterRoute(c, deps.afterRoute, { path: route.path, status: response.status });
      }
      return response;
    });
  }
}
