import {
  CleanupTrigger,
  SqlCleanupSettingsStore,
  createSweepRunner,
} from "../platform/adapters/cleanup";
import { SettingsService } from "../platform/adapters/settings";
import { RealtimeKitVoiceTransport } from "../platform/adapters/cloudflare/RealtimeKitVoiceTransport";
import { createTargetUsedBytes } from "../platform/adapters/storage";
import { addedStorageTargets } from "./addedStorage";
import { MultiBucketObjectStorage, type StorageTargetBinding } from "../platform/adapters/cloudflare/MultiBucketObjectStorage";
import { TurnstileBotGuard } from "../platform/adapters/cloudflare/TurnstileBotGuard";
import { DailyVoiceTransport } from "../platform/adapters/daily";
import { LiveKitVoiceTransport } from "../platform/adapters/livekit";
import {
  BatchedUsageRecorder,
  CachedUsageEvaluator,
  SqlUsageSettingsStore,
  findUsagePreset,
  presetToLimits,
  type MetricRegistry,
  type UsagePreset,
  STORAGE_PROVIDER,
} from "../platform/adapters/usage";
import { SqlVoiceSessionStore, VoiceRouter, createVoiceBudgetView, createVoiceUsageSink } from "../platform/adapters/voice";
import { SERVER_GROUP } from "../platform/settings";
import type { BotGuard, Coordinator, Database, ObjectStorage, UsageRecorder, UsageStore } from "../platform/contracts";
import type { CleanupServices } from "./app";
import type { VoiceConfig } from "./config";
import type { UsageAdminServices } from "./routes";
import type { S3TargetSettings } from "./storageConfig";
import { SqlStudioSessionStore } from "../platform/adapters/studio";
import { SqlLibraryStore } from "../platform/adapters/library";
import { countStorageBytes, storageLimitGate } from "./storageUsage";
import { StudioSessionService } from "./studioSessions";
import { VoiceShowService } from "./voiceShows";

/** The usage pieces one running app shares: counting, checking, and what the admin routes need. */
export interface UsageRuntime {
  readonly registry: MetricRegistry;
  readonly recorder: BatchedUsageRecorder;
  readonly evaluator: CachedUsageEvaluator;
  readonly admin: UsageAdminServices;
  /** The app database (counting its own rows), shared by everything that needs one. */
  readonly database: Database;
  /** The admin setting groups, kept in `database`. */
  readonly settings: SettingsService;
}

export interface UsageRuntimeOptions {
  /** Metrics the host's adapters count, declared by the host. */
  readonly registry: MetricRegistry;
  /** Where counters are kept (the host's coordinator). */
  readonly store: UsageStore;
  /** Dated provider presets the admin can pick from. Never applied silently. */
  readonly presets: readonly UsagePreset[];
  /**
   * Opens the app database. Gets the recorder so the adapter can count its own
   * rows; the settings are stored in this same database.
   */
  readonly openDatabase: (recorder: UsageRecorder) => Database;
  /** Receives detail for server logs. Never shown to visitors. */
  readonly log?: (detail: string) => void;
}

export function createUsageRuntime(options: UsageRuntimeOptions): UsageRuntime {
  const { registry, store, presets } = options;
  let evaluator: CachedUsageEvaluator | null = null;
  let settings: SettingsService | null = null;
  const recorder = new BatchedUsageRecorder({
    registry,
    store,
    // Until the usage settings load, the first flush waits `server.usageFirstFlushSeconds`.
    flushIntervalMs: () =>
      (evaluator?.cachedSettings().flushIntervalSeconds ?? settings?.peek("server").usageFirstFlushSeconds ?? SERVER_GROUP.defaults.usageFirstFlushSeconds) * 1_000,
  });
  const database = options.openDatabase(recorder);
  const settingsStore = new SqlUsageSettingsStore(database);
  const appSettings = new SettingsService(database, { log: options.log ?? (() => undefined) });
  settings = appSettings;
  const created = new CachedUsageEvaluator({
    registry,
    store,
    settingsStore,
    recorder,
    retryBoundsSeconds: async () => {
      const server = await appSettings.get("server");
      return { min: server.usageRetryMinSeconds, max: server.usageRetryMaxSeconds };
    },
  });
  evaluator = created;
  return {
    registry,
    recorder,
    evaluator: created,
    database,
    settings: appSettings,
    admin: {
      evaluator: created,
      settingsStore,
      listPresets: () =>
        presets.map(({ id, name, provider, checkedOn, sourceUrl }) => ({ id, name, provider, checkedOn, sourceUrl })),
      presetLimits: (id) => {
        const preset = findUsagePreset(presets, id);
        return preset === undefined ? null : presetToLimits(preset, registry);
      },
    },
  };
}

export interface VoiceRuntimeOptions {
  readonly config: VoiceConfig | null;
  readonly usage: UsageRuntime;
  /** Receives failure detail for server logs. Never shown to visitors. */
  readonly log: (detail: string) => void;
  readonly fetchFn?: typeof fetch;
}

/**
 * Builds the voice router from config, or `null` when no provider is set up.
 * The order here is only the fallback: the admin's stored `voice` priority decides
 * (Cloudflare, Daily, LiveKit by default). The host must have declared each
 * configured provider's usage source, or this fails at start.
 */
export function createVoiceRouter(options: VoiceRuntimeOptions): VoiceRouter | null {
  const { config, usage } = options;
  if (config === null) {
    return null;
  }
  const transports = [];
  if (config.cloudflare !== null) {
    transports.push(
      new RealtimeKitVoiceTransport({
        ...config.cloudflare,
        tuning: () => usage.settings.get("voice"),
        ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
      }),
    );
  }
  if (config.daily !== null) {
    transports.push(
      new DailyVoiceTransport({
        apiKey: config.daily.apiKey,
        tuning: () => usage.settings.get("voice"),
        ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
      }),
    );
  }
  if (config.livekit !== null) {
    transports.push(
      new LiveKitVoiceTransport({
        ...config.livekit,
        tuning: () => usage.settings.get("voice"),
        ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
      }),
    );
  }
  if (transports.length === 0) {
    return null;
  }
  // Fail at start, not silently open: every transport's usage source must be declared by the host.
  for (const transport of transports) {
    for (const metric of [transport.capabilities.usageMetric, ...(transport.capabilities.alsoMeasuredIn ?? [])]) {
      usage.registry.require({ metric, provider: transport.providerId });
    }
  }
  return new VoiceRouter({
    transports,
    settings: () => usage.settings.get("voice"),
    budget: createVoiceBudgetView(usage.evaluator, transports, async () => (await usage.settings.get("voice")).prepareAtPercent),
    usage: createVoiceUsageSink(usage.recorder, usage.evaluator),
    log: options.log,
  });
}

/** The live-show service for the voice routes, or `null` when there is no router. Shows are kept in the app database. */
/** The studio command log and sync. The lease is read back from `coordinator`; the log is kept in the app database. */
export function createStudioSessionService(coordinator: Coordinator, usage: UsageRuntime, log: (detail: string) => void): StudioSessionService {
  const tracks = new SqlLibraryStore(usage.database);
  return new StudioSessionService({ store: new SqlStudioSessionStore(usage.database), coordinator, tracks, settings: usage.settings, log });
}

export function createVoiceShowService(
  router: VoiceRouter | null,
  usage: UsageRuntime,
  coordinator: Coordinator,
  log: (detail: string) => void,
): VoiceShowService | null {
  return router === null
    ? null
    : new VoiceShowService({ router, store: new SqlVoiceSessionStore(usage.database), coordinator, settings: usage.settings, log });
}

export interface CleanupRuntimeOptions {
  readonly db: Database;
  readonly storage: ObjectStorage;
  /** Where the `server.cleanupRereadSeconds` setting comes from. Without it the seed default applies. */
  readonly settings?: SettingsService;
  /** Receives failure detail for server logs. Never shown to visitors. */
  readonly log: (detail: string) => void;
  readonly nowFn?: () => number;
}

/** Lazy cleanup for any host that has a database and object storage (ADR 0003, decision 6). No cron. */
export function createCleanupServices(options: CleanupRuntimeOptions): CleanupServices {
  const settingsStore = new SqlCleanupSettingsStore(options.db, options.nowFn);
  const appSettings = options.settings;
  const sweepExpired = createSweepRunner(options.db, options.storage);
  // Jobs the app adds, by name, so building the app twice does not run one twice.
  const tasks = new Map<string, () => Promise<unknown>>();
  const trigger = new CleanupTrigger({
    db: options.db,
    settings: settingsStore,
    sweep: async (now, settings) => {
      for (const [name, task] of tasks) await task().catch((error: unknown) => options.log(`${name} failed: ${error instanceof Error ? error.message : String(error)}`));
      return sweepExpired(now, settings);
    },
    ...(appSettings === undefined
      ? {}
      : { refreshMs: async () => (await appSettings.get("server")).cleanupRereadSeconds * 1_000 }),
    log: options.log,
    ...(options.nowFn === undefined ? {} : { nowFn: options.nowFn }),
  });
  return { settingsStore, poke: () => trigger.poke(), invalidate: () => trigger.invalidate(), register: (name, task) => void tasks.set(name, task) };
}

export interface ObjectStorageRuntimeOptions {
  /** The storage set at install, or `null` when there is none. */
  readonly target: S3TargetSettings | null;
  /**
   * Files kept by the host itself. Where there is no `target` this is the storage set at install; beside one it
   * should be `readOnly`, so files stored before the change stay reachable.
   */
  readonly own?: StorageTargetBinding | null;
  /** The session secret, which opens the keys of the storages the admin added. */
  readonly secret: string | null;
  readonly usage: UsageRuntime;
  readonly fetchFn?: typeof fetch;
}

/**
 * S3-compatible object storage for any host. Bytes in use come from the app database (stored
 * objects plus open upload reservations). The on/off switch, order and size cap are the admin's
 * `storage` settings and the request timeout is the admin setting
 * `server.storageRequestTimeoutMs`, read on every request.
 */
export function createObjectStorage(options: ObjectStorageRuntimeOptions): ObjectStorage {
  const { target, usage } = options;
  const own = options.own ?? null;
  const installed: StorageTargetBinding | null = target === null ? own : { config: target.config, s3: target.s3 };
  const storage = new MultiBucketObjectStorage({
    mayTake: storageLimitGate(usage),
    targets: [installed, target === null ? null : own].filter((binding) => binding !== null),
    addedTargets: addedStorageTargets(usage.database, options.secret),
    getTargetUsedBytes: createTargetUsedBytes(usage.database),
    onOperation: (kind) => {
      const metric = kind === "write" ? "storage.writes" : "storage.reads";
      // A host that does not declare the storage counters does not count them.
      if (usage.registry.get({ metric, provider: STORAGE_PROVIDER }) !== undefined) usage.recorder.recordUsage(metric, STORAGE_PROVIDER, 1);
    },
    addedCacheMsFn: async () => (await usage.settings.get("server")).storageListCacheSeconds * 1_000,
    timeoutMsFn: async () => (await usage.settings.get("server")).storageRequestTimeoutMs,
    tuningFn: async () => {
      if (installed === null) return {};
      const storage = await usage.settings.get("storage");
      return { [installed.config.targetId]: { enabled: storage.primaryEnabled, priority: storage.primaryPriority, softCapBytes: storage.primarySoftCapBytes } };
    },
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
  });
  countStorageBytes(usage, storage);
  return storage;
}

export interface BotGuardRuntimeOptions {
  readonly secretKey: string;
  readonly usage: { readonly settings: { get(key: "server"): Promise<{ readonly turnstileTimeoutMs: number }> } };
  readonly expectedHostname?: string;
  readonly fetchFn?: typeof fetch;
}

/**
 * Cloudflare Turnstile check that works from any host (outbound HTTPS only). The timeout is the
 * admin setting `server.turnstileTimeoutMs`, read on every check.
 */
export function createBotGuard(options: BotGuardRuntimeOptions): BotGuard {
  return new TurnstileBotGuard({
    secretKey: options.secretKey,
    timeoutMsFn: async () => (await options.usage.settings.get("server")).turnstileTimeoutMs,
    ...(options.expectedHostname === undefined ? {} : { expectedHostname: options.expectedHostname }),
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
  });
}
