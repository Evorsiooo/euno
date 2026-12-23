import { createClient } from "@libsql/client";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Hono } from "hono";
import { DAILY_USAGE_PRESETS, declareDailyUsage } from "../../platform/adapters/daily";
import { LibsqlDatabase } from "../../platform/adapters/libsql";
import { LIVEKIT_USAGE_PRESETS, declareLiveKitUsage } from "../../platform/adapters/livekit";
import { SqlCoordinator } from "../../platform/adapters/coordinator";
// Single files, not the Cloudflare barrel: the barrel pulls in the Durable Object, which only exists on Workers.
import { CLOUDFLARE_USAGE_PRESETS } from "../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareUsage } from "../../platform/adapters/cloudflare/usageSources";
import { declareUsage, LIBSQL_PROVIDER, LIBSQL_USAGE_SOURCES, MetricRegistry, NODE_USAGE_SOURCES, STORAGE_USAGE_SOURCES } from "../../platform/adapters/usage";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { prepareConfig } from "../../worker/bootstrap";
import { createApp, type AppBindings, type AppServices } from "../../worker/app";
import { ConfigError, parseAppConfig, type ConfigSource } from "../../worker/config";
import {
  createCleanupServices,
  createObjectStorage,
  createUsageRuntime,
  createVoiceRouter,
  createVoiceShowService,
  createStudioSessionService,
} from "../../worker/services";
import { parseS3Target } from "../../worker/storageConfig";
import { createPublicFetch } from "./publicFetch";

/**
 * Node host (a container on Fly, Oracle, a home server, Cloud Run and similar). Reads the
 * process settings, builds the services and hands them to the shared `createApp`. It holds no
 * routes and no rules. The database is any libSQL URL: a local file, or Turso.
 */
export interface NodeRuntime {
  readonly app: Hono<{ Bindings: AppBindings }>;
  readonly services: AppServices;
  /** Flushes counters and closes the database connection. */
  readonly close: () => Promise<void>;
}

export interface NodeRuntimeOptions {
  readonly fetchFn?: typeof fetch;
  readonly log?: (detail: string) => void;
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
  if (!url.startsWith("file:")) return;
  const [address = ""] = url.split("?");
  const file = address.startsWith("file://") ? fileURLToPath(address) : address.slice("file:".length);
  if (file !== "" && file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
}

export async function buildNodeRuntime(source: ConfigSource, options: NodeRuntimeOptions = {}): Promise<NodeRuntime> {
  const log = options.log ?? ((detail: string) => console.error(`euno: ${detail}`));
  const parsedConfig = parseAppConfig(source);
  const storageTarget = parseS3Target(source);
  const databaseAt = readDatabase(source);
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
  declareCloudflareUsage(registry);
  declareDailyUsage(registry);
  declareLiveKitUsage(registry);
  declareUsage(registry, [...STORAGE_USAGE_SOURCES, ...LIBSQL_USAGE_SOURCES, ...NODE_USAGE_SOURCES]);
  const usage = createUsageRuntime({
    registry,
    store: coordinator,
    presets: [...CLOUDFLARE_USAGE_PRESETS, ...DAILY_USAGE_PRESETS, ...LIVEKIT_USAGE_PRESETS],
    log,
    openDatabase: (recorder) => {
      countRows = (read, written) => {
        recorder.recordUsage("db.rows_read", LIBSQL_PROVIDER, read);
        recorder.recordUsage("db.rows_written", LIBSQL_PROVIDER, written);
      };
      return database;
    },
  });
  // First start: bring the schema up to date and make the secrets the owner did not set (shared code).
  const config = await prepareConfig({ database, config: parsedConfig, migrations: BUNDLED_MIGRATIONS, log });
  const voiceLog = (detail: string): void => log(`voice: ${detail}`);
  const voice = createVoiceRouter({
    config: config.voice,
    usage,
    log: voiceLog,
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
  });
  // Always there: an admin can add storage from the Storage page even when none was set at install.
  const storage = createObjectStorage({
    target: storageTarget,
    secret: config.session.secret,
    usage,
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
  });
  const services: AppServices = {
    coordinator,
    usage,
    settings: usage.settings,
    voice,
    voiceShows: createVoiceShowService(voice, usage, coordinator, voiceLog),
    studioSessions: createStudioSessionService(coordinator, usage, voiceLog),
    storage,
    cleanup: createCleanupServices({ db: database, storage, settings: usage.settings, log }),
    // `server.ts` overwrites this header on every request, so a visitor cannot set it.
    clientAddress: (request) => request.headers.get(CLIENT_ADDRESS_HEADER),
    publicFetch: createPublicFetch(),
  };
  return {
    app: createApp(services, config),
    services,
    close: async () => {
      await usage.recorder.flush();
      client.close();
    },
  };
}
