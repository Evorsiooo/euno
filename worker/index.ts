import { Hono } from "hono";
import type {
  AuthVerificationResult,
  RateLimitRequest,
  RateLimitResult,
  SessionPrincipal,
} from "../platform/contracts";
import { registerRoutes, type RouteRuntimeDeps } from "./http/defineRoute";
import { createApiRoutes } from "./routes";

export { ChannelCoordinator } from "../platform/adapters/cloudflare/ChannelCoordinator";

// CSPRNG fallback salt when IP_HASH_SALT secret is unset; rotates per isolate and UTC day.
const EPHEMERAL_ISOLATE_SALT = crypto.randomUUID();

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

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function readRateLimitSalt(bindings: Env): string {
  const fields = new Map<string, unknown>(Object.entries(bindings));
  const configured = fields.get("IP_HASH_SALT");
  return typeof configured === "string" && configured.length > 0
    ? configured
    : EPHEMERAL_ISOLATE_SALT;
}

const defaultRouteDeps: RouteRuntimeDeps<Env> = {
  // Phase 4 replaces this fail-closed baseline stub with WebCrypto session + SSO verification.
  authenticate: async (): Promise<AuthVerificationResult> => ({
    authenticated: false,
    principal: null,
  }),
  checkRateLimit: async (
    request: RateLimitRequest,
    bindings: Env,
  ): Promise<RateLimitResult> => {
    assertRequiredBindings(bindings);
    const stub = bindings.COORDINATOR.getByName("global-rate-limit");
    return stub.checkAndIncrementRateLimit(request);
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

export function createWorkerApp(deps: RouteRuntimeDeps<Env> = defaultRouteDeps): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();
  registerRoutes(app, createApiRoutes<Env>(), deps);
  return app;
}

const app = createWorkerApp();

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    assertRequiredBindings(env);
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
