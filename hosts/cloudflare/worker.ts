import type { Hono } from "hono";
import {
  CLOUDFLARE_D1_PROVIDER,
  CLOUDFLARE_USAGE_PRESETS,
  CLOUDFLARE_WORKERS_PROVIDER,
  CloudflareCoordinator,
  CloudflareD1Database,
  declareCloudflareUsage,
} from "../../platform/adapters/cloudflare";
import { DAILY_USAGE_PRESETS, declareDailyUsage } from "../../platform/adapters/daily";
import { LIVEKIT_USAGE_PRESETS, declareLiveKitUsage } from "../../platform/adapters/livekit";
import { MetricRegistry } from "../../platform/adapters/usage";
import { createApp, type AppBindings, type AppServices } from "../../worker/app";
import { parseAppConfig, type ConfigSource } from "../../worker/config";
import { createUsageRuntime, createVoiceRouter, createVoiceShowService } from "../../worker/services";

/**
 * Cloudflare Workers host. Reads the Worker's bindings and settings, builds
 * the services, and hands them to the shared `createApp`. It holds no routes
 * and no rules.
 */
export { ChannelCoordinator } from "../../platform/adapters/cloudflare/ChannelCoordinator";

interface HostRuntime {
  readonly app: Hono<{ Bindings: AppBindings }>;
  readonly services: AppServices;
}

// One runtime per `env`: the first request of an isolate builds it, later ones reuse it.
const runtimes = new WeakMap<object, HostRuntime>();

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

/** The Worker's plain-text settings (secrets and variables). Bindings are objects and are skipped. */
function readConfigSource(env: Env): ConfigSource {
  const source: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string") {
      source[key] = value;
    }
  }
  return source;
}

function buildRuntime(env: Env): HostRuntime {
  // Workers allow at most 100,000 PBKDF2 rounds (ADR 0003); a deploy may set a lower ceiling.
  const config = parseAppConfig({ PBKDF2_ITERATIONS_CEILING: "100000", ...readConfigSource(env) });
  const coordinator = new CloudflareCoordinator({ namespace: env.COORDINATOR });
  const registry = new MetricRegistry();
  declareCloudflareUsage(registry);
  declareDailyUsage(registry);
  declareLiveKitUsage(registry);
  const usage = createUsageRuntime({
    registry,
    store: coordinator,
    presets: [...CLOUDFLARE_USAGE_PRESETS, ...DAILY_USAGE_PRESETS, ...LIVEKIT_USAGE_PRESETS],
    log: (detail) => console.error(`euno: ${detail}`),
    openDatabase: (recorder) =>
      new CloudflareD1Database(env.DB, {
        ...(config.databaseMaxBatchSize === null ? {} : { maxBatchSize: config.databaseMaxBatchSize }),
        usage: { recorder, provider: CLOUDFLARE_D1_PROVIDER },
      }),
  });
  const voiceLog = (detail: string): void => console.error(`euno: voice: ${detail}`);
  const voice = createVoiceRouter({ config: config.voice, usage, log: voiceLog });
  const services: AppServices = {
    coordinator,
    usage,
    settings: usage.settings,
    voice,
    voiceShows: createVoiceShowService(voice, usage, voiceLog),
    // Not wired: needs the R2 storage wiring (roadmap step 8). `createCleanupServices` is ready for it.
    cleanup: null,
    clientAddress: (request) => request.headers.get("cf-connecting-ip"),
  };
  return { app: createApp(services, config), services };
}

function resolveRuntime(env: Env): HostRuntime {
  const cached = runtimes.get(env);
  if (cached !== undefined) {
    return cached;
  }
  const built = buildRuntime(env);
  runtimes.set(env, built);
  return built;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    assertRequiredBindings(env);
    const { app, services } = resolveRuntime(env);
    // Every invocation of this Worker is billed, so each one is counted; the count is flushed after the response.
    services.usage.recorder.recordUsage("http.requests", CLOUDFLARE_WORKERS_PROVIDER, 1);
    ctx.waitUntil(services.usage.recorder.flushIfDue());
    if (new URL(request.url).pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
