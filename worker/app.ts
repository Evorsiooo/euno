import { sha256Hex } from "../platform/contracts";
import { logError } from "./http/log";
import { createBotGuard } from "./services";
import type { BotCheck } from "./http/botCheck";
import { Hono } from "hono";
import type { CleanupSettingsStore } from "../platform/adapters/cleanup";
import type { SettingsRuntime } from "./routes";
import { WebCryptoAuthProvider } from "../platform/adapters/auth";
import { createAccountRuntime } from "./accounts";
import { createExternalAuthRuntime } from "./externalAuth";
import { createAuditRuntime } from "./audit";
import { createTrash } from "./trash";
import { createBackups } from "./backups";
import { createLibraryRuntime } from "./library";
import { createPlaylistRuntime } from "./playlists";
import { createAutoDjRuntime } from "./autoDj";
import { createPlayHistory } from "./history";
import { createReplays } from "./replays";
import { createReplayVoice } from "./replayVoice";
import { createPublicReplays } from "./replaysPublic";
import { createStudioCohosts } from "./studioCohosts";
import { createStorageAdmin } from "./storageAdmin";
import { makeConnectionsAdmin } from "./connections";
import { createNowPlayingRuntime } from "./nowPlaying";
import { createDeskAir, settledHistory } from "./deskAir";
import { createUploadRuntime } from "./libraryUpload";
import { createScheduleRuntime } from "./schedule";
import { repickingAfterChanges } from "./repickAfterChanges";
import { createImageRuntime } from "./images";
import { pictureOwnerExists } from "./pictureOwners";
import { createReleaseStore } from "./lastRelease";
import { makeUpdatesRuntime } from "./updates";
import { makeInstallRuntime } from "./install/runtime";
import type { Installer, Later, RunningBuild } from "../core/install/installer";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { VoiceRouter } from "../platform/adapters/voice";
import {
  makePrincipal,
  type AuthVerificationResult,
  type Coordinator,
  type ObjectStorage,
  type RateLimitRequest,
  type RateLimitResult,
  type SessionPrincipal,
} from "../platform/contracts";
import type { AppConfig } from "./config";
import { registerRoutes, type RegisteredRoute, type ResponseCache, type RouteRuntimeDeps } from "./http/defineRoute";

export type { ResponseCache };
import { createApiRoutes } from "./routes";
import { SERVER_MODULES } from "../modules/server";
import type { ServerModule } from "../modules/serverTypes";
import { createModuleRoutes, listeningGated, moduleAdjustments, moduleBackground, moduleLimit, vaultOf } from "./modules";
import { createModuleApi } from "./moduleApi";
import { createModuleIngest } from "./moduleIngest";
import { createModuleQueue } from "./moduleQueue";
import type { UsageRuntime } from "./services";
import type { StudioSessionService } from "./studioSessions";
import type { VoiceShowService } from "./voiceShows";

/**
 * What a host hands to `createApp`. Each host builds these from its own
 * bindings and settings; nothing here names a vendor.
 */
export interface AppServices {
  /** Leases, rate limits and usage counters. */
  readonly coordinator: Coordinator;
  readonly usage: UsageRuntime;
  /** Null when no voice provider is set up. Built at start; the voice routes use it through `voiceShows`. */
  readonly voice: VoiceRouter | null;
  /** Live voice shows (join, listen, end). Null when no voice provider is set up. */
  readonly voiceShows?: VoiceShowService | null;
  /** Live studio command log and sync. Null when the host has none. */
  readonly studioSessions?: StudioSessionService | null;
  /**
   * Lazy cleanup (ADR 0003, decision 6), or null when the host cannot run it yet
   * (for example, no object storage is wired). The app pokes it on admin and
   * studio requests; it decides on its own whether a sweep is due.
   */
  readonly cleanup: CleanupServices | null;
  /** Object storage (uploads, deletes), or null when none is set up. The Library cannot add or remove audio without it. */
  readonly storage?: ObjectStorage | null;
  /**
   * The admin setting groups (rate limits, lease lifetime, timings, auth tuning and the rest), or
   * null: every setting then keeps its seed default and the settings routes answer 503.
   */
  readonly settings?: SettingsRuntime | null;
  /**
   * A shared store for answers of public cacheable reads, keyed without unknown query parameters.
   * Null or absent: every request runs its handler.
   */
  readonly responseCache?: ResponseCache | null;
  /** Sends a storage check to its upload link. A host that takes uploads itself answers its own links here. */
  readonly storageFetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** The host's way of building the app again after a voice or sign-in service is set up. */
  readonly connectionsChanged?: () => void;
  /** Calls an address a person typed. A host whose own `fetch` can reach a private network gives a guarded one. */
  readonly publicFetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** A host that can build itself (a server started with `npm run serve`); others install through GitHub. */
  readonly installer?: ((running: RunningBuild) => Installer) | undefined;
  /** Runs an install on with the page closed. Without it, only an open page moves an install along. */
  readonly later?: Later | undefined;
  /** The visitor's network address as this host sees it, or null. Used only to derive a hashed key. */
  readonly clientAddress: (request: Request) => string | null;
}

export interface CleanupServices {
  readonly settingsStore: CleanupSettingsStore;
  /** Starts a sweep if one is due. Never throws. */
  readonly poke: () => Promise<void>;
  /** Drops remembered settings after an admin save. */
  readonly invalidate: () => void;
  /** Adds a job to every sweep, by name (a later one of the same name replaces it). */
  readonly register?: (name: string, task: () => Promise<unknown>) => void;
}

/** The app does not read bindings; hosts pass whatever they like to `fetch`. */
export type AppBindings = Record<string, unknown>;

function extractBearerToken(headerValue: string | null): string | null {
  if (headerValue === null || !headerValue.slice(0, 7).toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = headerValue.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Builds the session provider from checked config. A present-but-weak secret
 * throws `AuthConfigError` so a bad deploy fails at start. A missing
 * `SESSION_SECRET` returns `null`: public routes stay available and protected
 * routes stay closed (401), and one error line is logged.
 */
function createAuth(config: AppConfig, settings: SettingsRuntime | null): WebCryptoAuthProvider | null {
  if (config.session.secret === null) {
    logError("session_secret_missing", "authenticated routes return 401 until SESSION_SECRET is set");
    return null;
  }
  return new WebCryptoAuthProvider({
    session: {
      cookieName: config.session.cookieName,
      sessionSecret: config.session.secret,
      ttlSeconds: config.session.ttlSeconds,
      secure: config.session.secure,
      sameSite: "Lax",
      path: "/",
    },
    ...(config.crossOriginSso === null ? {} : { crossOriginSso: config.crossOriginSso }),
    ...(config.pbkdf2IterationsCeiling === null ? {} : { pbkdf2IterationsCeiling: config.pbkdf2IterationsCeiling }),
    ...(settings === null
      ? {}
      : {
          tuning: async () => {
            const [security, server] = await Promise.all([settings.get("security"), settings.get("server")]);
            return {
              pbkdf2Iterations: security.pbkdf2Iterations,
              pbkdf2MaxAcceptedIterations: security.pbkdf2MaxAcceptedIterations,
              tokenClockSkewSeconds: server.tokenClockSkewSeconds,
            };
          },
        }),
  });
}

/** The bot check, when the host has its keys and the admin has switched it on. */
function botCheckFor(services: AppServices, config: AppConfig): () => Promise<BotCheck | null> {
  const keys = config.botCheckOff ? null : config.botCheck;
  const settings = services.settings;
  if (keys === null || settings === undefined || settings === null) return () => Promise.resolve(null);
  const check: BotCheck = { siteKey: keys.siteKey, guard: createBotGuard({ secretKey: keys.secretKey, usage: { settings } }) };
  return async () => {
    try {
      return (await settings.get("security")).botCheck ? check : null;
    } catch {
      // Settings that cannot be read must not lock every visitor out: the switch is off by default.
      return null;
    }
  };
}

/** The hashed, daily-changing key of an anonymous visitor (ADR 0004: no raw address is stored or logged). */
function createSenderKey(services: AppServices, config: AppConfig): (request: Request) => Promise<string> {
  // Every app instance must derive the same key for the same visitor, or each instance would
  // count separately and a limit would not hold. So without `IP_HASH_SALT` the salt comes from the
  // session secret (never stored or logged; only a hash of it with the address is used). Only an
  // app with neither gets a random salt per start, which makes its limits per instance.
  const salt = config.ipHashSalt ?? (config.session.secret === null ? crypto.randomUUID() : `euno-visitor-key:${config.session.secret}`);
  return async (request) => {
    const address = services.clientAddress(request) ?? "anonymous";
    const dayBucket = new Date().toISOString().slice(0, 10);
    const digest = await sha256Hex(`${salt}:${dayBucket}:${address}`);
    return `anon:${digest.slice(0, 16)}`;
  };
}

/**
 * The route layer's runtime dependencies: cookie or bearer authentication, the
 * coordinator's rate limit, and a daily-rotating hashed key for anonymous
 * visitors (ADR 0004 privacy rule: no raw address is stored or logged).
 */
export function createRuntimeDeps(
  services: AppServices,
  config: AppConfig,
  // `createApp` passes the provider it already built, so the start-up log line appears once.
  auth: WebCryptoAuthProvider | null = createAuth(config, services.settings ?? null),
  modules: readonly ServerModule[] = SERVER_MODULES,
  background: (path: string) => Promise<void> = () => Promise.resolve(),
): RouteRuntimeDeps<AppBindings> {
  const accounts = createAccountRuntime(services, config, auth);
  const audit = createAuditRuntime(services, (id) => accounts?.service.describeAccount(id) ?? Promise.resolve(null));
  const senderKey = createSenderKey(services, config);
  return {
    authenticate: async (request): Promise<AuthVerificationResult> => {
      if (auth === null) {
        return { authenticated: false, principal: null };
      }
      const cookieAuth = await auth.verifyRequest(request);
      if (cookieAuth.authenticated) {
        return cookieAuth;
      }
      const bearerToken = extractBearerToken(request.headers.get("authorization"));
      const claim = bearerToken === null ? null : await auth.verifyCrossOriginToken(bearerToken);
      if (claim === null) {
        return { authenticated: false, principal: null };
      }
      return {
        authenticated: true,
        principal: makePrincipal({
          userId: `sso:${claim.externalSubject}`,
          role: claim.role,
          channels: claim.channels,
          issuedAtUtcMs: claim.issuedAtUtcMs,
          expiresAtUtcMs: claim.expiresAtUtcMs,
        }),
      };
    },
    // A session cookie only proves who signed in. Every route that needs a sign-in re-reads the
    // account, so a deleted user or a changed role applies at once (ADR 0004). No account service
    // means no sessions could have been issued, so nothing passes.
    recheckPrincipal: (principal) => accounts?.service.recheck(principal) ?? Promise.resolve(null),
    responseCache: services.responseCache ?? null,
    ...(audit === null || accounts === null ? {} : { recordAudit: (principal, entry) => audit.record(principal, entry) }),
    resolveRateLimit: async (scope, seed) => {
      try {
        const table: Readonly<Record<string, typeof seed>> | undefined = await services.settings?.get("rateLimits");
        return table?.[scope] ?? (await moduleLimit(services, modules, scope)) ?? seed;
      } catch {
        // A settings failure must not close the routes: the route's own seed limit applies.
        return seed;
      }
    },
    botCheck: botCheckFor(services, config),
    resolveHttpPolicy: async () => {
      // A settings failure must not open the routes to other sites: the closed seed policy applies.
      try {
        return (await services.settings?.get("http")) ?? SETTINGS_GROUPS.http.defaults;
      } catch {
        return SETTINGS_GROUPS.http.defaults;
      }
    },
    checkRateLimit: (request: RateLimitRequest): Promise<RateLimitResult> =>
      services.coordinator.checkAndIncrementRateLimit(request),
    afterRoute: async ({ path, status }): Promise<void> => {
      // Admin and studio requests prove someone is running the station; a failed request proves nothing.
      if (services.cleanup !== null && status < 400 && /^\/api\/(admin|studio)\//.test(path)) {
        await services.cleanup.poke();
      }
      if (status < 400) await background(path);
    },
    deriveActorKey: async (request: Request, principal: SessionPrincipal | null): Promise<string> =>
      principal === null ? senderKey(request) : `user:${principal.userId}`,
  };
}

/**
 * The one shared app: routes, rules and error handling for every host.
 * Fails at start (throws) on a weak secret; never on a listener request.
 */
export function createApp(
  services: AppServices,
  config: AppConfig,
  modules: readonly ServerModule[] = SERVER_MODULES,
): Hono<{ Bindings: AppBindings }> {
  const app = new Hono<{ Bindings: AppBindings }>();
  const { cleanup } = services;
  const auth = createAuth(config, services.settings ?? null);
  const accounts = createAccountRuntime(services, config, auth);
  const audit = createAuditRuntime(services, (id) => accounts?.service.describeAccount(id) ?? Promise.resolve(null));
  const externalAuth = createExternalAuthRuntime(services, config, auth);
  const images = createImageRuntime(services, pictureOwnerExists(services));
  const library = createLibraryRuntime(services, images);
  // A track has one picture, wherever it is listed.
  const playlists = { ...createPlaylistRuntime(services), coverUrls: async (ids: readonly string[]) => (await library.coverUrls?.(ids)) ?? new Map<string, string>() };
  const history = createPlayHistory(services);
  const storageAdmin = createStorageAdmin(services, config.session.secret);
  const connections =
    config.session.secret === null || accounts === null
      ? null
      : {
          ...makeConnectionsAdmin(services.usage.database, config.session.secret, () => services.connectionsChanged?.()),
          confirmPassword: (userId: string, password: string) => accounts.service.confirmPassword(userId, password),
        };
  const replays = createReplays(services, async (id) => (await accounts?.service.describeAccount(id))?.username ?? "");
  const replayVoice = createReplayVoice(services);
  const publicReplays = createPublicReplays(services, async (ids) => (await library.coverUrls?.(ids)) ?? new Map<string, string>());
  const studioCohosts = createStudioCohosts(services);
  const autoDj = createAutoDjRuntime(services, images, history, (fill) => moduleAdjustments(services, modules, fill));
  const desk = createDeskAir(services, library, history, async (id) => (await accounts?.service.describeAccount(id))?.username ?? "");
  const nowPlaying = createNowPlayingRuntime(services, autoDj, desk);
  // A deleted track also leaves what is about to play.
  const libraryAndTimeline = {
    ...library,
    async remove(ids: readonly string[]) {
      await library.remove(ids);
      await autoDj.drop?.(ids).catch((error: unknown) => logError("timeline_drop_failed", error));
    },
  };
  const trash = createTrash(services, images);
  cleanup?.register?.("trash", () => trash.purgeExpired());
  const upload = createUploadRuntime(services, trash);
  const backups = createBackups(services, config.session.secret);
  const schedule = createScheduleRuntime(services, (id) => accounts?.service.describeAccount(id) ?? Promise.resolve(null), images);
  // A change on the Playlists or Schedule screens is heard at once, not after the songs already lined up.
  const { playlists: livePlaylists, schedule: liveSchedule } = repickingAfterChanges(autoDj, playlists, schedule);
  const updates = makeUpdatesRuntime({ settings: services.settings === undefined ? null : () => services.settings!.get("updates"), store: createReleaseStore(services.usage.database) });
  const install = accounts === null ? null : makeInstallRuntime(services, config.session.secret, modules, updates, (userId, password) => accounts.service.confirmPassword(userId, password));
  const routes = createApiRoutes<AppBindings>({
    resolveInstall: () => install,
    resolveAccounts: () => accounts,
    resolveExternalAuth: () => externalAuth,
    resolveAudit: () => audit,
    resolveHistory: () => settledHistory(history, desk),
    resolveReplays: () => replays,
    resolveReplayVoice: () => replayVoice,
    resolvePublicReplays: () => publicReplays,
    resolveStudioCohosts: () => studioCohosts,
    resolveStorageAdmin: () => storageAdmin,
    resolveConnections: () => connections,
    resolveLibrary: () => libraryAndTimeline,
    resolveTrash: () => trash,
    resolveBackups: () => backups.routes,
    resolvePlaylists: () => livePlaylists,
    resolveNowPlaying: () => nowPlaying,
    resolveDeskAir: () => desk,
    resolveUpload: () => upload,
    resolveSchedule: () => liveSchedule,
    resolveImages: () => images,
    resolveAutoDj: () => autoDj,
    resolveUpdates: () => updates,
    resolveCoordinator: () => services.coordinator,
    resolveSettings: () => services.settings ?? null,
    resolveVoice: () => services.voiceShows ?? null,
    resolveStudioSessions: () => services.studioSessions ?? null,
    resolveStationBroadcast: () => services.studioSessions ?? null,
    resolveUsageAdmin: () => (services.usage.admin === null ? null : { ...services.usage.admin, voiceProviders: services.voiceShows?.providerIds() ?? [] }),
    resolveCleanupAdmin: () =>
      cleanup === null ? null : { settingsStore: cleanup.settingsStore, invalidate: cleanup.invalidate },
  });
  const host = { queue: createModuleQueue(services, autoDj), vault: vaultOf(config.session.secret) };
  const forModules = moduleBackground(services, modules, host.queue, host.vault);
  const deps = createRuntimeDeps(services, config, auth, modules, async (path) => {
    await forModules(path);
    // Listeners count too: a station with an audience gets its backups without anyone opening the admin pages.
    // Not after the backup routes themselves: one request must not do two steps, past a host's request limit.
    if (/^\/api\/(admin(?!\/backups)|studio|now-playing)\b/.test(path)) await backups.visit();
  });
  const all: RegisteredRoute<AppBindings>[] = [...routes];
  const moduleApi = createModuleApi(() => all, deps, audit === null ? null : (principal, entry) => audit.record(principal, entry, "ai"), deps.recordAudit ?? null);
  const coverUrls = async (ids: readonly string[]) => (await library.coverUrls?.(ids)) ?? new Map<string, string>();
  all.push(...createModuleRoutes<AppBindings>(services, modules, createSenderKey(services, config), { ...host, coverUrls, ingest: createModuleIngest(services, upload, playlists, audit), app: moduleApi, dropFromTimeline: async (ids) => autoDj.drop?.(ids) }));
  registerRoutes(app, listeningGated(services, modules, all), deps);
  return app;
}
