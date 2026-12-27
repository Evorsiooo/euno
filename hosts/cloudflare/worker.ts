import { isServerPath } from "../../core/net/serverPath";
import type { Hono } from "hono";
import {
  CLOUDFLARE_D1_PROVIDER,
  CLOUDFLARE_USAGE_PRESETS,
  CLOUDFLARE_WORKERS_PROVIDER,
  CloudflareCoordinator,
  CloudflareD1Database,
  declareCloudflareUsage,
  ChannelCoordinator as Coordinator,
} from "../../platform/adapters/cloudflare";
import { DAILY_USAGE_PRESETS, declareDailyUsage } from "../../platform/adapters/daily";
import { LIVEKIT_USAGE_PRESETS, declareLiveKitUsage } from "../../platform/adapters/livekit";
import { MetricRegistry, declareUsage, DURABLE_OBJECTS_PROVIDER, DURABLE_OBJECTS_USAGE_SOURCES, STORAGE_USAGE_SOURCES } from "../../platform/adapters/usage";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { createApp, type AppBindings, type AppServices, type ResponseCache } from "../../worker/app";
import { BootstrapError, prepareConfig } from "../../worker/bootstrap";
import { parseAppConfig, type AppConfig, type ConfigSource } from "../../worker/config";
import { createCleanupServices, createUsageRuntime, createVoiceRouter, createVoiceShowService, createStudioSessionService, createObjectStorage } from "../../worker/services";
import { createConnectedApp, hostOnly } from "../../worker/connections";
import type { Reloading } from "../../worker/reloadingApp";
import { importLegacyStorage, legacyLeftovers, legacyR2Storage } from "../../worker/legacyStorage";

/**
 * Cloudflare Workers host. Reads the Worker's bindings and settings, builds
 * the services, and hands them to the shared `createApp`. It holds no routes
 * and no rules.
 */
interface HostRuntime {
  readonly app: Hono<{ Bindings: AppBindings }>;
  readonly services: AppServices;
  /** Does what the app asked to be run later; answers as `Later.runs` does. */
  readonly runDue: () => Promise<number | null>;
}

/** The Durable Object whose alarm runs background work; no channel has this name. */
const BACKGROUND_OBJECT = "euno:background";

/**
 * The app's coordinator, which also wakes the app: a Durable Object alarm needs no request, no cron and no setup
 * (https://developers.cloudflare.com/durable-objects/api/alarms/, read 2026-12-27).
 */
export class ChannelCoordinator extends Coordinator {
  override async alarm(): Promise<void> {
    const { runDue, services } = await (await resolveRuntime(this.env)).current();
    services.usage.recorder.recordUsage("http.requests", DURABLE_OBJECTS_PROVIDER, 1);
    const again = await runDue();
    if (again !== null) await this.wakeIn(again);
    await services.usage.recorder.flushIfDue();
  }
}

/**
 * Stores public cacheable answers in Cloudflare's per-data-centre cache (`caches.default`). The key
 * is built by the shared code without unknown query parameters. Any failure means "not cached":
 * the route then just runs. Whether this works on a `workers.dev` address is UNKNOWN (the Cloudflare
 * docs say cache operations are functional on custom domains).
 */
/** Cloudflare's `caches.default`, which the standard `CacheStorage` type does not list. */
const edgeCache = (): Cache => (caches as CacheStorage & { readonly default: Cache }).default;

const workerResponseCache: ResponseCache = {
  async match(key) {
    try {
      return (await edgeCache().match(new Request(key))) ?? null;
    } catch {
      return null;
    }
  },
  async put(key, response) {
    try {
      await edgeCache().put(new Request(key), response);
    } catch {
      // Not stored; the next request runs the route again.
    }
  },
};

// One runtime per `env`: the first request of an isolate builds it, later ones reuse it.
// A runtime that failed to start is dropped, so the next request tries again.
const runtimes = new WeakMap<object, Promise<Reloading<HostRuntime>>>();

function assertRequiredBindings(env: Env): void {
  const missing: string[] = [];
  if (!env.DB) {
    missing.push("DB");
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

async function buildRuntime(env: Env): Promise<Reloading<HostRuntime>> {
  // Workers allow at most 100,000 PBKDF2 rounds (ADR 0003); a deploy may set a lower ceiling.
  const source = readConfigSource(env);
  const parsedConfig = parseAppConfig({ PBKDF2_ITERATIONS_CEILING: "100000", ...hostOnly(source) });
  // The recorder is made just below; calls made while it is being made are not counted.
  let countCall: () => void = () => undefined;
  const coordinator = new CloudflareCoordinator({ namespace: env.COORDINATOR, onCall: () => countCall() });
  const registry = new MetricRegistry();
  declareCloudflareUsage(registry);
  declareDailyUsage(registry);
  declareLiveKitUsage(registry);
  declareUsage(registry, [...STORAGE_USAGE_SOURCES, ...DURABLE_OBJECTS_USAGE_SOURCES]);
  const usage = createUsageRuntime({
    registry,
    store: coordinator,
    presets: [...CLOUDFLARE_USAGE_PRESETS, ...DAILY_USAGE_PRESETS, ...LIVEKIT_USAGE_PRESETS],
    log: (detail) => console.error(`euno: ${detail}`),
    openDatabase: (recorder) => {
      countCall = () => recorder.recordUsage("http.requests", DURABLE_OBJECTS_PROVIDER, 1);
      return new CloudflareD1Database(env.DB, {
        ...(parsedConfig.databaseMaxBatchSize === null ? {} : { maxBatchSize: parsedConfig.databaseMaxBatchSize }),
        usage: { recorder, provider: CLOUDFLARE_D1_PROVIDER },
      });
    },
  });
  // First start: bring the schema up to date and make the secrets the owner did not set (shared code).
  const config = await prepareConfig({
    database: usage.database,
    config: parsedConfig,
    migrations: BUNDLED_MIGRATIONS,
    log: (detail) => console.info(`euno: ${detail}`),
  });
  // Every storage is set up on the Storage page. An older install's `R2_*` values are copied there once.
  const oldStorage = { storage: legacyR2Storage(source), database: usage.database, settings: usage.settings, secret: config.session.secret };
  const oldLog = (detail: string): void => console.info(`euno: ${detail}`);
  legacyLeftovers(source, oldStorage.storage, oldLog);
  await importLegacyStorage({ ...oldStorage, log: oldLog });
  const storage = createObjectStorage({ secret: config.session.secret, usage });
  const cleanup = createCleanupServices({
    db: usage.database,
    storage,
    settings: usage.settings,
    log: (detail) => console.error(`euno: cleanup: ${detail}`),
  });
  const voiceLog = (detail: string): void => console.error(`euno: voice: ${detail}`);
  // Voice and sign-in services are set up on the website, so the app is built again when they change.
  const assemble = (connected: AppConfig, connectionsChanged: () => void): HostRuntime => {
    const voice = createVoiceRouter({ config: connected.voice, usage, log: voiceLog });
    let task: () => Promise<number | null> = () => Promise.resolve(null);
    const services: AppServices = {
      later: {
        in: (seconds) => {
          usage.recorder.recordUsage("http.requests", DURABLE_OBJECTS_PROVIDER, 1);
          return env.COORDINATOR.get(env.COORDINATOR.idFromName(BACKGROUND_OBJECT)).wakeIn(seconds);
        },
        runs: (next) => void (task = next),
      },
      coordinator,
      usage,
      settings: usage.settings,
      voice,
      responseCache: workerResponseCache,
      voiceShows: createVoiceShowService(voice, usage, coordinator, voiceLog),
      studioSessions: createStudioSessionService(coordinator, usage, voiceLog),
      storage,
      cleanup,
      clientAddress: (request) => request.headers.get("cf-connecting-ip"),
      connectionsChanged,
    };
    return { app: createApp(services, connected), services, runDue: () => task() };
  };
  // Every request reads the settings, so the first one of a cold start has them read while the connections are.
  const [connected] = await Promise.all([
    createConnectedApp<HostRuntime>(source, {
      config,
      database: usage.database,
      checkEveryMs: async () => (await usage.settings.get("server")).storageListCacheSeconds * 1_000,
      log: (detail) => console.info(`euno: ${detail}`),
      assemble,
    }),
    usage.settings.getAll(),
  ]);
  return connected;
}

function resolveRuntime(env: Env): Promise<Reloading<HostRuntime>> {
  const cached = runtimes.get(env);
  if (cached !== undefined) {
    return cached;
  }
  const built = buildRuntime(env);
  runtimes.set(env, built);
  built.catch(() => {
    if (runtimes.get(env) === built) {
      runtimes.delete(env);
    }
  });
  return built;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    assertRequiredBindings(env);
    const isApi = isServerPath(new URL(request.url).pathname);
    let runtime: HostRuntime;
    try {
      runtime = await (await resolveRuntime(env)).current();
    } catch (error) {
      if (!(error instanceof BootstrapError)) {
        throw error;
      }
      // The database could not be prepared (for example, it was briefly down). Say nothing about why.
      console.error(`euno: start-up failed: ${error.message}`, error.cause);
      return isApi ? new Response(JSON.stringify({ ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "Service unavailable" } }), { status: 503, headers: { "content-type": "application/json; charset=utf-8" } }) : env.ASSETS.fetch(request);
    }
    const { app, services } = runtime;
    // Every invocation of this Worker is billed, so each one is counted; the count is flushed after the response.
    services.usage.recorder.recordUsage("http.requests", CLOUDFLARE_WORKERS_PROVIDER, 1);
    ctx.waitUntil(services.usage.recorder.flushIfDue());
    if (isApi) {
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
