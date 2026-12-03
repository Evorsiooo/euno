import { Hono } from "hono";
import {
  WebCryptoAuthProvider,
  type WebCryptoAuthProviderOptions,
} from "../platform/adapters/auth";
import {
  CLOUDFLARE_D1_PROVIDER,
  CLOUDFLARE_USAGE_PRESETS,
  CLOUDFLARE_WORKERS_PROVIDER,
  CloudflareCoordinator,
  CloudflareD1Database,
  declareCloudflareUsage,
} from "../platform/adapters/cloudflare";
import {
  BatchedUsageRecorder,
  CachedUsageEvaluator,
  MetricRegistry,
  SqlUsageSettingsStore,
  findUsagePreset,
  presetToLimits,
} from "../platform/adapters/usage";
import type {
  AuthVerificationResult,
  CrossOriginSsoConfig,
  RateLimitRequest,
  RateLimitResult,
  SessionPrincipal,
} from "../platform/contracts";
import { registerRoutes, type RouteRuntimeDeps } from "./http/defineRoute";
import { createApiRoutes, type UsageAdminServices } from "./routes";

export { ChannelCoordinator } from "../platform/adapters/cloudflare/ChannelCoordinator";

// CSPRNG fallback salt when IP_HASH_SALT secret is unset; rotates per isolate and UTC day.
const EPHEMERAL_ISOLATE_SALT = crypto.randomUUID();
const DEFAULT_SESSION_COOKIE_NAME = "euno_session";
const DEFAULT_SESSION_TTL_SECONDS = 86_400;

const authProviderCache = new WeakMap<object, WebCryptoAuthProvider>();
const coordinatorCache = new WeakMap<object, CloudflareCoordinator>();

interface UsageRuntime {
  readonly recorder: BatchedUsageRecorder;
  readonly admin: UsageAdminServices;
}

// Declared once per isolate. Adapters declare what they count; limits are admin settings, never code.
const usageRegistry = new MetricRegistry();
declareCloudflareUsage(usageRegistry);
const usageRuntimeCache = new WeakMap<object, UsageRuntime>();

function assertRequiredBindings(env: Env): void {
  const missing: string[] = [];
  if (!env.DB) {
    missing.push("DB");
  }
  if (!env.MEDIA_PRIMARY) {
    missing.push("MEDIA_PRIMARY");
  }
  if (!env.COORDINATOR) {
    missing.push("COORDINATOR");
  }
  if (!env.ASSETS || typeof env.ASSETS.fetch !== "function") {
    missing.push("ASSETS");
  }
  if (missing.length > 0) {
    throw new Error(`Missing required Cloudflare bindings: ${missing.join(", ")}`);
  }
}

function readEnvString(bindings: Env, key: string): string | undefined {
  const fields = new Map<string, unknown>(Object.entries(bindings));
  const value = fields.get(key);
  return typeof value === "string" ? value : undefined;
}

function buildAuthProviderOptions(bindings: Env): WebCryptoAuthProviderOptions {
  const sessionSecret = readEnvString(bindings, "SESSION_SECRET") ?? "";
  const cookieName = readEnvString(bindings, "SESSION_COOKIE_NAME");
  const ssoSecret = readEnvString(bindings, "CROSS_ORIGIN_SSO_SECRET");

  const crossOriginSso: CrossOriginSsoConfig | undefined =
    ssoSecret !== undefined
      ? {
          secret: ssoSecret,
          issuer: readEnvString(bindings, "CROSS_ORIGIN_SSO_ISSUER") ?? "euno",
          audience: readEnvString(bindings, "CROSS_ORIGIN_SSO_AUDIENCE") ?? "euno-api",
        }
      : undefined;

  return {
    session: {
      cookieName: cookieName && cookieName.trim().length > 0 ? cookieName : DEFAULT_SESSION_COOKIE_NAME,
      sessionSecret,
      ttlSeconds: DEFAULT_SESSION_TTL_SECONDS,
      secure: readEnvString(bindings, "SESSION_COOKIE_SECURE") !== "false",
      sameSite: "Lax",
      path: "/",
    },
    crossOriginSso,
  };
}

/**
 * Validates that auth secrets on `env` are configured and strong enough for production.
 * Throws `AuthConfigError` fail-fast if `SESSION_SECRET` or `CROSS_ORIGIN_SSO_SECRET` is weak or missing.
 */
export function assertAuthSecretsConfigured(env: Env): void {
  const provider = new WebCryptoAuthProvider(buildAuthProviderOptions(env));
  authProviderCache.set(env, provider);
}

const missingSecretWarned = new WeakSet<object>();

/**
 * Per-request startup guard (cheap after the first call per isolate env).
 * A present-but-invalid secret aborts with `AuthConfigError` so a bad deploy fails loudly.
 * A missing `SESSION_SECRET` keeps public routes (`/api/health`, `/api/clock`) available but logs an
 * error once per isolate; protected routes stay closed (401).
 */
export function ensureAuthConfigured(env: Env): void {
  if (authProviderCache.has(env)) {
    return;
  }
  const sessionSecret = readEnvString(env, "SESSION_SECRET");
  if (sessionSecret === undefined || sessionSecret.length === 0) {
    if (!missingSecretWarned.has(env)) {
      missingSecretWarned.add(env);
      console.error("euno: SESSION_SECRET is not set; authenticated routes will return 401 until it is configured.");
    }
    return;
  }
  assertAuthSecretsConfigured(env);
}

function resolveAuthProvider(bindings: Env): WebCryptoAuthProvider | null {
  const cached = authProviderCache.get(bindings);
  if (cached !== undefined) {
    return cached;
  }

  const sessionSecret = readEnvString(bindings, "SESSION_SECRET");
  if (sessionSecret === undefined || sessionSecret.length === 0) {
    // Allow local dev / E2E public endpoints to run without SESSION_SECRET; protected routes fail closed (401).
    return null;
  }

  const provider = new WebCryptoAuthProvider(buildAuthProviderOptions(bindings));
  authProviderCache.set(bindings, provider);
  return provider;
}

function resolveCoordinator(bindings: Env): CloudflareCoordinator | null {
  if (!bindings.COORDINATOR) {
    return null;
  }
  const cached = coordinatorCache.get(bindings);
  if (cached !== undefined) {
    return cached;
  }
  const coordinator = new CloudflareCoordinator({ namespace: bindings.COORDINATOR });
  coordinatorCache.set(bindings, coordinator);
  return coordinator;
}

function resolveUsageRuntime(bindings: Env): UsageRuntime | null {
  const cached = usageRuntimeCache.get(bindings);
  if (cached !== undefined) {
    return cached;
  }
  const store = resolveCoordinator(bindings);
  if (store === null || !bindings.DB) {
    return null;
  }
  let evaluator: CachedUsageEvaluator | null = null;
  const recorder = new BatchedUsageRecorder({
    registry: usageRegistry,
    store,
    flushIntervalMs: () => (evaluator?.cachedSettings().flushIntervalSeconds ?? 10) * 1_000,
  });
  const settingsStore = new SqlUsageSettingsStore(
    new CloudflareD1Database(bindings.DB, { usage: { recorder, provider: CLOUDFLARE_D1_PROVIDER } }),
  );
  const created = new CachedUsageEvaluator({ registry: usageRegistry, store, settingsStore, recorder });
  evaluator = created;
  const runtime: UsageRuntime = {
    recorder,
    admin: {
      evaluator: created,
      settingsStore,
      listPresets: () =>
        CLOUDFLARE_USAGE_PRESETS.map(({ id, name, provider, checkedOn, sourceUrl }) => ({ id, name, provider, checkedOn, sourceUrl })),
      presetLimits: (id) => {
        const preset = findUsagePreset(CLOUDFLARE_USAGE_PRESETS, id);
        return preset === undefined ? null : presetToLimits(preset, usageRegistry);
      },
    },
  };
  usageRuntimeCache.set(bindings, runtime);
  return runtime;
}

function extractBearerToken(headerValue: string | null): string | null {
  if (headerValue === null) {
    return null;
  }
  if (!headerValue.slice(0, 7).toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = headerValue.slice(7).trim();
  return token.length > 0 ? token : null;
}

async function authenticateWithProvider(
  request: Request,
  bindings: Env,
): Promise<AuthVerificationResult> {
  const provider = resolveAuthProvider(bindings);
  if (provider === null) {
    return { authenticated: false, principal: null };
  }

  const cookieAuth = await provider.verifyRequest(request);
  if (cookieAuth.authenticated) {
    return cookieAuth;
  }

  const bearerToken = extractBearerToken(request.headers.get("authorization"));
  if (bearerToken === null) {
    return { authenticated: false, principal: null };
  }

  const claim = await provider.verifyCrossOriginToken(bearerToken);
  if (claim === null) {
    return { authenticated: false, principal: null };
  }

  return {
    authenticated: true,
    principal: {
      userId: `sso:${claim.externalSubject}`,
      role: claim.role,
      allowedChannelIds: claim.allowedChannelIds,
      issuedAtUtcMs: claim.issuedAtUtcMs,
      expiresAtUtcMs: claim.expiresAtUtcMs,
    },
  };
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function readRateLimitSalt(bindings: Env): string {
  const configured = readEnvString(bindings, "IP_HASH_SALT");
  return configured && configured.length > 0 ? configured : EPHEMERAL_ISOLATE_SALT;
}

/**
 * Constructs production `RouteRuntimeDeps<Env>` wired to `WebCryptoAuthProvider`,
 * `CloudflareCoordinator`, and privacy-preserving daily salted actor hashing.
 */
export function createWorkerRuntimeDeps(): RouteRuntimeDeps<Env> {
  return {
    authenticate: authenticateWithProvider,
    checkRateLimit: async (
      request: RateLimitRequest,
      bindings: Env,
    ): Promise<RateLimitResult> => {
      assertRequiredBindings(bindings);
      const coordinator = resolveCoordinator(bindings);
      if (coordinator === null) {
        throw new Error("Missing required Cloudflare bindings: COORDINATOR");
      }
      return coordinator.checkAndIncrementRateLimit(request);
    },
    deriveActorKey: async (
      request: Request,
      principal: SessionPrincipal | null,
      bindings: Env,
    ): Promise<string> => {
      if (principal !== null) {
        return `user:${principal.userId}`;
      }
      // Rotate anonymous rate-limit hashes daily with configured or CSPRNG salt (ADR 0004 privacy invariant).
      const rawIp = request.headers.get("cf-connecting-ip") ?? "anonymous";
      const dayBucket = new Date().toISOString().slice(0, 10);
      const salt = readRateLimitSalt(bindings);
      const digest = await sha256Hex(`${salt}:${dayBucket}:${rawIp}`);
      return `anon:${digest.slice(0, 16)}`;
    },
  };
}

/** Creates the Hono Worker app with typed API routes and injected platform services. */
export function createWorkerApp(
  deps: RouteRuntimeDeps<Env> = createWorkerRuntimeDeps(),
): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();
  const routes = createApiRoutes<Env>({
    resolveCoordinator,
    resolveUsageAdmin: (bindings) => resolveUsageRuntime(bindings)?.admin ?? null,
  });
  registerRoutes(app, routes, deps);
  return app;
}

const app = createWorkerApp();

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    assertRequiredBindings(env);
    // Every invocation of this Worker is billed, so each one is counted; the count is flushed after the response.
    const usage = resolveUsageRuntime(env);
    if (usage !== null) {
      usage.recorder.recordUsage("http.requests", CLOUDFLARE_WORKERS_PROVIDER, 1);
      ctx.waitUntil(usage.recorder.flushIfDue());
    }
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      ensureAuthConfigured(env);
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
