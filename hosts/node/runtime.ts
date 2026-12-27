import { createClient } from "@libsql/client";
import { createNodeLater } from "./later";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { DAILY_USAGE_PRESETS, declareDailyUsage } from "../../platform/adapters/daily";
import { makeOneTimeCode, SqlUserStore } from "../../platform/adapters/auth";
import { LibsqlDatabase } from "../../platform/adapters/libsql";
import { LIVEKIT_USAGE_PRESETS, declareLiveKitUsage } from "../../platform/adapters/livekit";
import { SqlCoordinator } from "../../platform/adapters/coordinator";
// Single files, not the Cloudflare barrel: the barrel pulls in the Durable Object, which only exists on Workers.
import { CLOUDFLARE_VOICE_PRESETS } from "../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareVoiceUsage } from "../../platform/adapters/cloudflare/usageSources";
import { declareUsage, LIBSQL_PROVIDER, LIBSQL_USAGE_SOURCES, MetricRegistry, NODE_USAGE_SOURCES, STORAGE_USAGE_SOURCES } from "../../platform/adapters/usage";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { prepareConfig } from "../../worker/bootstrap";
import { createApp, type AppBindings, type AppServices } from "../../worker/app";
import { ConfigError, parseAppConfig, type AppConfig, type ConfigSource } from "../../worker/config";
import {
  createCleanupServices,
  createObjectStorage,
  createUsageRuntime,
  createVoiceRouter,
  createVoiceShowService,
  createStudioSessionService,
} from "../../worker/services";
import { createConnectedApp, hostOnly } from "../../worker/connections";
import { importLegacyStorage, legacyLeftovers, legacyS3Storage } from "../../worker/legacyStorage";
import { createPublicFetch } from "./publicFetch";
import { createMemoryResponseCache } from "./responseCache";
import { createServerInstaller } from "./install/serverInstaller";
import type { Database } from "../../platform/contracts";
import { createNodeDisk, databaseFile, readPlacement } from "./storage";

/**
 * Node host (a container on Fly, Oracle, a home server, Cloud Run and similar). Reads the
 * process settings, builds the services and hands them to the shared `createApp`. It holds no
 * routes and no rules. The database is any libSQL URL: a local file, or Turso. Files go to this server's disk, or to
 * storage added on the website.
 */
export interface NodeRuntime {
  readonly app: Pick<Hono<{ Bindings: AppBindings }>, "fetch" | "request">;
  readonly services: AppServices;
  /** Serves the files kept on this server's disk (`/media`), or `null` when none are. */
  readonly media: ((request: Request) => Promise<Response>) | null;
  /** Flushes counters and closes the database connection. */
  readonly close: () => Promise<void>;
}

export interface NodeRuntimeOptions {
  readonly fetchFn?: typeof fetch;
  readonly log?: (detail: string) => void;
  /** Stops the process for `scripts/serve.mjs` to start it again. */
  readonly restart?: () => void;
}

/** Set by `server.ts` from the connection (or from the deployer's trusted proxy header), never from the visitor. */
export const CLIENT_ADDRESS_HEADER = "x-euno-client-address";

const DEFAULT_DATABASE_URL = "file:./data/euno.db";

function readDatabase(source: ConfigSource): { url: string; authToken?: string } {
  const url = source.DATABASE_URL?.trim() || DEFAULT_DATABASE_URL;
  if (!/^(file:|libsql:|https?:|wss?:)/.test(url)) {
    throw new ConfigError("DATABASE_URL must start with file:, libsql:, https: or wss:");
  }
  const authToken = source.DATABASE_AUTH_TOKEN?.trim();
  return authToken === undefined || authToken.length === 0 ? { url } : { url, authToken };
}

/** SQLite makes a missing database file but not a missing folder, so a fresh install would not start. */
function makeDatabaseFolder(url: string): void {
  const file = databaseFile(url);
  if (file !== null) mkdirSync(path.dirname(file), { recursive: true });
}

/**
 * On your own server, whoever reads its log already runs it. So while no admin exists and `SETUP_CODE` is unset, a new
 * code is made at each start and written there, and there is nothing to think up (ADR 0004, decision 4). Several copies
 * would each make a different code, so there one has to be set.
 */
async function withSetupCode(config: AppConfig, shared: boolean, database: LibsqlDatabase, log: (detail: string) => void): Promise<AppConfig> {
  if (shared || config.setupCode !== null || (await new SqlUserStore(database).hasAdmin())) return config;
  const setupCode = makeOneTimeCode();
  log(`setup code for the first admin: ${setupCode} (open /setup; a new code is made at each start until an admin exists)`);
  return { ...config, setupCode };
}

/** Only under `npm run serve`, which restarts after an install and undoes one that will not start, and only for one copy. */
function selfInstall(source: ConfigSource, database: Database, restart: (() => void) | undefined): Pick<AppServices, "installer"> {
  const root = source.EUNO_ROOT?.trim() || null;
  const several = Number(source.INSTANCE_COUNT?.trim() || "1") > 1;
  return root === null || restart === undefined || several ? {} : { installer: (running) => createServerInstaller({ root, database, running, restart }) };
}

export async function buildNodeRuntime(source: ConfigSource, options: NodeRuntimeOptions = {}): Promise<NodeRuntime> {
  const log = options.log ?? ((detail: string) => console.error(`euno: ${detail}`));
  const parsedConfig = parseAppConfig(hostOnly(source));
  const databaseAt = readDatabase(source);
  const placement = readPlacement(source, databaseAt.url);
  makeDatabaseFolder(databaseAt.url);
  const client = createClient(databaseAt);
  // The recorder is made just below; rows read while it is being made are not counted.
  let countRows: (read: number, written: number) => void = () => undefined;
  const database = new LibsqlDatabase(client, {
    onRows: (read, written) => countRows(read, written),
    ...(parsedConfig.databaseMaxBatchSize === null ? {} : { maxBatchSize: parsedConfig.databaseMaxBatchSize }),
  });
  // The coordinator lives in the app's own database (ADR 0003, decision 4). One process, or Turso for several.
  const coordinator = new SqlCoordinator({ db: database });
  const registry = new MetricRegistry();
  // Only the plans and counters that fit this host: RealtimeKit voice works from anywhere, Workers and D1 do not.
  declareCloudflareVoiceUsage(registry);
  declareDailyUsage(registry);
  declareLiveKitUsage(registry);
  // A database file on this machine has no plan to run out of, so its rows are not counted or shown.
  const hosted = databaseFile(databaseAt.url) === null;
  declareUsage(registry, [...STORAGE_USAGE_SOURCES, ...(hosted ? LIBSQL_USAGE_SOURCES : []), ...NODE_USAGE_SOURCES]);
  const usage = createUsageRuntime({
    registry,
    store: coordinator,
    presets: [...CLOUDFLARE_VOICE_PRESETS, ...DAILY_USAGE_PRESETS, ...LIVEKIT_USAGE_PRESETS],
    log,
    openDatabase: (recorder) => {
      if (hosted) countRows = (read, written) => {
        recorder.recordUsage("db.rows_read", LIBSQL_PROVIDER, read);
        recorder.recordUsage("db.rows_written", LIBSQL_PROVIDER, written);
      };
      return database;
    },
  });
  // First start: bring the schema up to date and make the secrets the owner did not set (shared code).
  const prepared = await prepareConfig({ database, config: parsedConfig, migrations: BUNDLED_MIGRATIONS, log });
  const config = await withSetupCode(prepared, placement.shared, database, log);
  // A start with no session secret set has one by now: `prepareConfig` made it.
  const disk = createNodeDisk({ placement, secret: config.session.secret ?? crypto.randomUUID(), settings: usage.settings, log });
  // Every other storage is set up on the Storage page. An older install's `S3_*` values are copied there once.
  const oldStorage = legacyS3Storage(source);
  legacyLeftovers(source, oldStorage, log);
  await importLegacyStorage({ storage: oldStorage, database, settings: usage.settings, secret: config.session.secret, log });
  const storage = createObjectStorage({
    own: disk?.binding ?? null,
    secret: config.session.secret,
    usage,
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
  });
  const cleanup = createCleanupServices({ db: database, storage, settings: usage.settings, log });
  const responseCache = createMemoryResponseCache(async () => {
    const server = await usage.settings.get("server");
    return { maxEntries: server.answerCacheMaxEntries, maxBytes: server.answerCacheMaxBytes };
  });
  const voiceLog = (detail: string): void => log(`voice: ${detail}`);
  const publicFetch = createPublicFetch();
  // Voice and sign-in services are set up on the website, so the app is built again when they change. Their addresses
  // are typed there, so the calls are kept off this machine's own network.
  const voiceFetch: typeof fetch = options.fetchFn ?? ((url, init) => publicFetch(url instanceof Request ? url.url : url.toString(), init ?? {}));
  let latest: AppServices | null = null;
  const later = createNodeLater(log);
  const assemble = (connected: AppConfig, connectionsChanged: () => void) => {
    const voice = createVoiceRouter({
      config: connected.voice,
      usage,
      log: voiceLog,
      fetchFn: voiceFetch,
    });
    const services: AppServices = {
      later,
      coordinator,
      usage,
      settings: usage.settings,
      voice,
      voiceShows: createVoiceShowService(voice, usage, coordinator, voiceLog),
      studioSessions: createStudioSessionService(coordinator, usage, voiceLog),
      storage,
      cleanup,
      // `server.ts` overwrites this header on every request, so a visitor cannot set it.
      clientAddress: (request) => request.headers.get(CLIENT_ADDRESS_HEADER),
      publicFetch,
      responseCache,
      ...(disk === null ? {} : { storageFetch: disk.fetch }),
      connectionsChanged,
      ...selfInstall(source, database, options.restart),
    };
    latest = services;
    return createApp(services, connected);
  };
  const reloading = await createConnectedApp(source, {
    config,
    database,
    checkEveryMs: async () => (await usage.settings.get("server")).storageListCacheSeconds * 1_000,
    log,
    assemble,
  });
  // A restart loses the timer: look once for an install that was under way.
  await later.in(0);
  return {
    app: {
      fetch: async (request) => (await reloading.current()).fetch(request),
      request: async (input, init) => (await reloading.current()).request(input, init),
    },
    get services() {
      return latest!;
    },
    media: disk?.handle ?? null,
    close: async () => {
      later.stop();
      await usage.recorder.flush();
      client.close();
    },
  };
}
