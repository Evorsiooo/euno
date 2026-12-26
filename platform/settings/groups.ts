import {
  DEFAULT_DRIFT_SERVO_CONFIG,
  DEFAULT_MAX_BOOST_DB,
  DEFAULT_MAX_CUT_DB,
  DEFAULT_MAX_HISTORY,
  DEFAULT_MAX_RTT_MS,
  DEFAULT_MAX_TRUE_PEAK_DB,
  DEFAULT_PLAYBACK_CONFIG,
  DEFAULT_CROSSFADE_MS,
  DEFAULT_SERVER_CLOCK_MAX_RTT_MS,
  DEFAULT_STALE_AFTER_MS,
  DEFAULT_STUDIO_LOG_MAX_ENTRIES,
  DEFAULT_STUDIO_MAX_APPLY_AHEAD_MS,
  DEFAULT_TARGET_LUFS,
  DEFAULT_TIER_LADDER_CONFIG,
  DEFAULT_TRACK_SELECTION_TUNING,
  DEFAULT_VOICE_LEVELLER_SHAPE,
  DEFAULT_TEMPO_RETURN_MS,
  MAX_BEATMATCH_TEMPO_RATIO,
  MINIMAL_TIER_MAX_CROSSFADE_MS,
  MIN_BEATMATCH_TEMPO_RATIO,
  STUDIO_MAX_ID_LENGTH,
  STUDIO_MAX_TEXT_LENGTH,
} from "../../core";
import { SCREEN_TIMING_GROUP } from "./screenTimingGroup";
import { APPEARANCE_GROUP, HOMEPAGE_GROUP } from "./lookGroups";
import { ACCOUNTS_GROUP } from "./accountsGroup";
import { AUDIT_GROUP } from "./auditGroup";
import { EMBED_GROUP } from "./embedGroup";
import { STORAGE_GROUP } from "./storageGroup";
import { TRASH_GROUP } from "./trashGroup";
import { BACKUPS_GROUP } from "./backupsGroup";
import { LIBRARY_GROUP } from "./libraryGroup";
import { PLAYLISTS_GROUP, ROTATION_GROUP } from "./playlistsGroup";
import { PLAYER_GROUP, TAB_OWNERSHIP_GROUP } from "./playerGroup";
import { PREPARE_GROUP } from "./prepareGroup";
import { SCHEDULE_GROUP } from "./scheduleGroup";
import { IMAGES_GROUP } from "./imagesGroup";
import { STUDIO_LEASE_GROUP } from "./studioLeaseGroup";
export { STUDIO_LEASE_GROUP };
import { AUTO_DJ_GROUP } from "./autoDjGroup";
import { STATION_GROUP } from "./stationGroup";
import { LISTENER_VOICE_GROUP } from "./listenerVoiceGroup";
import { UPDATES_GROUP } from "./updatesGroup";
import { MODULES_GROUP } from "./modulesGroup";
import { RATE_LIMITS_GROUP } from "./rateLimitsGroup";
export { RATE_LIMITS_GROUP };
import { HISTORY_GROUP } from "./historyGroup";
import { REPLAYS_GROUP } from "./replaysGroup";
import { STUDIO_DEFAULTS_GROUP } from "./studioDefaultsGroup";
import { defineGroup, flag, idList, int, intList, num, originList, type GroupValues, type SettingsGroup } from "./fields";
import { SECURITY_GROUP } from "./securityGroup";
export { SECURITY_GROUP };

/**
 * Every admin setting group (ADR 0003, decision 5: nothing is hardcoded).
 *
 * The numbers here are only seed defaults: where a fresh install starts. They are
 * not product rules, and most are UNVALIDATED tuning guesses (see the comment on
 * the code each one comes from). Core values are imported from `core/`, so each
 * seed has one home. The bounds are safety limits against typos.
 *
 * Usage limits and cleanup are older groups with their own stores and routes
 * (`/api/admin/usage`, `/api/admin/cleanup`) and are not repeated here.
 */

const MS_DAY = 86_400_000;
const P = DEFAULT_PLAYBACK_CONFIG;
const S = DEFAULT_DRIFT_SERVO_CONFIG;
const T = DEFAULT_TIER_LADDER_CONFIG;
const K = DEFAULT_TRACK_SELECTION_TUNING;

/** Voice: provider order, switching, pausing, and how the provider calls are tuned (groups 1, 2, 3). */
export const VOICE_GROUP = defineGroup("voice", "admin", {
  /** Automatic switching to the next provider when one runs low. Off keeps the active provider. */
  autoSwitch: flag(true),
  /** When the provider in use has no budget left, listeners hear "live voice paused". The DJ is never cut. */
  pauseListenersWhenExhausted: flag(true),
  /** Provider ids, best first. A provider that is not set up is skipped; one not listed is tried last. */
  priority: idList(["cloudflare", "daily", "livekit"], 16),
  /** Percent of the hard limit at which the next provider is prepared (a choice made for Euno, not a provider figure). */
  prepareAtPercent: int(70, 1, 100),
  /** How long one call to a voice provider may take, in ms. */
  requestTimeoutMs: int(10_000, 100, 120_000),
  /** Longest join token life Euno asks a provider for, in seconds. The default is Cloudflare's 100-day API limit. */
  maxTokenLifeSeconds: int(100 * 24 * 60 * 60, 60, 31_536_000),
  /** A provider answer with at least this HTTP status counts as "unavailable". */
  unavailableFromStatus: int(500, 400, 599),
  /** Further statuses that count as "unavailable" (429 is a provider asking us to back off). */
  unavailableStatuses: intList([429], 400, 599, 20),
  /**
   * How long one issued join stays valid, in seconds. Each issued join is counted as this many
   * minutes of use (an upper bound), so a shorter life counts less but needs more re-joins.
   * UNVALIDATED starting value.
   */
  joinTtlSeconds: int(600, 60, 86_400),
  /**
   * Minutes counted against the provider's allowance when a listener joins (not the join's whole
   * life). Listeners then add `listenerHeartbeatMinutes` for each "still here" signal they send, so
   * only time spent connected is counted. DJ joins still count their whole life. UNVALIDATED.
   */
  listenerJoinMinutes: int(1, 0, 60),
  /** Minutes counted for each accepted "still here" signal from a listener. UNVALIDATED. */
  listenerHeartbeatMinutes: int(1, 1, 60),
  /** A show with no join for this long is over; the next DJ join starts a new show on the best provider. UNVALIDATED. */
  sessionIdleSeconds: int(6 * 60 * 60, 60, 7 * 86_400),
  /**
   * Data one person in live voice is sent in a minute, in KB (1,000 bytes). `voice.egress_bytes` is minutes times
   * this. UNVALIDATED: 40 kbit/s of Opus (the top of RFC 7587 section 3.1.1 for full-band speech) plus about
   * 20 kbit/s of packet headers (50 packets a second of about 50 bytes), 60 kbit/s in all. No provider was measured.
   */
  participantMinuteKb: int(450, 1, 100_000),
  /** How many times a join retries when another request changed the same show at the same moment. UNVALIDATED. */
  saveAttempts: int(3, 1, 10),
  /** How many co-hosts may be in one show besides its DJ. 0 turns co-hosting off. */
  maxCohosts: int(4, 0, 20),
  /** A co-host whose browser has not asked for this long is no longer listed as in the show. UNVALIDATED. */
  cohostGoneSeconds: int(60, 10, 3_600),
});

/** Listener playback machine (group 7). Times in ms. */
export const PLAYBACK_GROUP = defineGroup("playback", "public", {
  preloadLeadMs: int(P.preloadLeadMs, 0, MS_DAY),
  maxLoadAttempts: int(P.maxLoadAttempts, 1, 20),
  stallThresholdMs: int(P.stallThresholdMs, 1, MS_DAY),
  loadTimeoutMs: int(P.loadTimeoutMs, 1, MS_DAY),
  lateFadeToleranceMs: int(P.lateFadeToleranceMs, 0, MS_DAY),
  timelineRefreshLeadMs: int(P.timelineRefreshLeadMs, 0, MS_DAY),
  timelineRefreshCooldownMs: int(P.timelineRefreshCooldownMs, 1, MS_DAY),
  refreshJitterMaxMs: int(P.refreshJitterMaxMs, 0, MS_DAY),
  driftCheckIntervalMs: int(P.driftCheckIntervalMs, 1, MS_DAY),
  driftMaxSampleAgeMs: int(P.driftMaxSampleAgeMs, 1, MS_DAY),
  suspendGapMs: int(P.suspendGapMs, 1, MS_DAY),
  /** How often the player re-syncs with the server clock. */
  clockStaleAfterMs: int(P.clockStaleAfterMs, 1, MS_DAY),
  reconnectBaseDelayMs: int(P.reconnectBaseDelayMs, 1, MS_DAY),
  reconnectMaxDelayMs: int(P.reconnectMaxDelayMs, 1, MS_DAY),
  reconnectJitterRatio: num(P.reconnectJitterRatio, 0, 0.5),
  maxReconnectAttempts: int(P.maxReconnectAttempts, 0, 1_000),
  lastRetryDelayMs: int(P.lastRetryDelayMs, 0, MS_DAY),
  healthyRunMs: int(P.healthyRunMs, 0, MS_DAY),
});

/** Drift servo (group 8): how a deck that drifts from the schedule is corrected. */
export const DRIFT_SERVO_GROUP = defineGroup(
  "driftServo",
  "public",
  {
    deadbandMs: int(S.deadbandMs, 0, 60_000),
    hardSeekThresholdMs: int(S.hardSeekThresholdMs, 1, 600_000),
    minSettleAfterLoadMs: int(S.minSettleAfterLoadMs, 0, 600_000),
    seekCooldownMs: int(S.seekCooldownMs, 0, 600_000),
    standardRateMin: num(S.standardRateMin, 0.1, 1),
    standardRateMax: num(S.standardRateMax, 1, 4),
    standardRateGainPerMs: num(S.standardRateGainPerMs, 0, 1),
    conservativeRateMin: num(S.conservativeRateMin, 0.1, 1),
    conservativeRateMax: num(S.conservativeRateMax, 1, 4),
  },
  (v) => v.standardRateMin <= v.standardRateMax && v.conservativeRateMin <= v.conservativeRateMax,
);

/** Device tier ladder (group 9): when a struggling device drops to a lighter mix, and when it steps back up. */
export const DEVICE_TIERS_GROUP = defineGroup(
  "deviceTiers",
  "public",
  {
    /** How often the player looks at how well the device is keeping up. */
    sampleIntervalMs: int(5_000, 1_000, 600_000),
    stepDownCooldownMs: int(T.stepDownCooldownMs, 0, MS_DAY),
    stepUpCooldownMs: int(T.stepUpCooldownMs, 0, MS_DAY),
    stepDownSampleCount: int(T.stepDownSampleCount, 1, 1_000),
    stepUpSampleCount: int(T.stepUpSampleCount, 1, 1_000),
    pressureFrameDropRatio: num(T.pressureFrameDropRatio, 0, 1),
    healthyFrameDropRatio: num(T.healthyFrameDropRatio, 0, 1),
    pressureAudioGlitchCount: int(T.pressureAudioGlitchCount, 0, 100_000),
    healthyAudioGlitchCount: int(T.healthyAudioGlitchCount, 0, 100_000),
    pressureEventLoopLagMs: num(T.pressureEventLoopLagMs, 0, 60_000),
    healthyEventLoopLagMs: num(T.healthyEventLoopLagMs, 0, 60_000),
  },
  (v) =>
    v.healthyFrameDropRatio <= v.pressureFrameDropRatio &&
    v.healthyAudioGlitchCount <= v.pressureAudioGlitchCount &&
    v.healthyEventLoopLagMs <= v.pressureEventLoopLagMs,
);

/** Crossfade and tempo matching (group 10, part 1). */
export const TRANSITIONS_GROUP = defineGroup(
  "transitions",
  "public",
  {
    crossfadeMs: int(DEFAULT_CROSSFADE_MS, 0, 120_000),
    /** Longest crossfade on a device in the lightest tier. */
    minimalMaxCrossfadeMs: int(MINIMAL_TIER_MAX_CROSSFADE_MS, 0, 120_000),
    minTempoRatio: num(MIN_BEATMATCH_TEMPO_RATIO, 0.5, 1),
    maxTempoRatio: num(MAX_BEATMATCH_TEMPO_RATIO, 1, 2),
    /** How long the incoming track takes to ease back to its own speed after the overlap. */
    tempoReturnMs: int(DEFAULT_TEMPO_RETURN_MS, 0, 600_000),
  },
  (v) => v.minTempoRatio <= v.maxTempoRatio,
);

/** Loudness leveling (group 10, part 2). The default target is a common streaming level, not a broadcast standard. */
export const LOUDNESS_GROUP = defineGroup("loudness", "public", {
  targetLufs: num(DEFAULT_TARGET_LUFS, -70, 0),
  maxBoostDb: num(DEFAULT_MAX_BOOST_DB, 0, 60),
  maxCutDb: num(DEFAULT_MAX_CUT_DB, 0, 60),
  maxTruePeakDb: num(DEFAULT_MAX_TRUE_PEAK_DB, -30, 0),
});

/** How the DJ's speech is evened out before it goes on air (group 10, part 3). UNVALIDATED starting values. */
export const VOICE_BED_GROUP = defineGroup("voiceBed", "public", {
  /** A compressor on the DJ's microphone; the browser adds the gain back itself. Music and line-in are left alone. */
  levellerEnabled: flag(true),
  thresholdDb: num(-24, -60, 0),
  kneeDb: num(DEFAULT_VOICE_LEVELLER_SHAPE.kneeDb, 0, 40),
  ratio: num(DEFAULT_VOICE_LEVELLER_SHAPE.ratio, 1, 20),
  attackSec: num(DEFAULT_VOICE_LEVELLER_SHAPE.attackSec, 0, 1),
  releaseSec: num(DEFAULT_VOICE_LEVELLER_SHAPE.releaseSec, 0, 1),
});

/** How the Auto-DJ weighs candidate tracks (group 11). UNVALIDATED guesses. */
export const TRACK_SELECTION_GROUP = defineGroup("trackSelection", "admin", {
  weightFloor: num(K.weightFloor, 0.000_001, 1),
  flowBase: num(K.flowBase, 0, 10),
  flowNeutral: num(K.flowNeutral, 0, 1),
  bpmRatioSpan: num(K.bpmRatioSpan, 0.01, 10),
  energyGapFactor: num(K.energyGapFactor, 0, 10),
  keyCloseScore: num(K.keyCloseScore, 0, 1),
  keyNearScore: num(K.keyNearScore, 0, 1),
  keyFarScore: num(K.keyFarScore, 0, 1),
});

/** Clocks (group 12): how the browser and the SDK judge the server clock. */
export const CLOCKS_GROUP = defineGroup("clocks", "public", {
  outputStaleAfterMs: int(DEFAULT_STALE_AFTER_MS, 1, MS_DAY),
  outputMaxRttMs: int(DEFAULT_MAX_RTT_MS, 0, 600_000),
  outputHistorySize: int(DEFAULT_MAX_HISTORY, 1, 1_000),
  serverMaxRttMs: int(DEFAULT_SERVER_CLOCK_MAX_RTT_MS, 0, 600_000),
  outputMaxLatencyMs: int(1_000, 0, 5_000),
  clientTimeoutMs: int(8_000, 1, 600_000),
  clientMinTimeoutMs: int(500, 1, 600_000),
  clientClockSamples: int(3, 1, 50),
});

/** Other timeouts, caches and retry timings (group 13). */
export const SERVER_GROUP = defineGroup(
  "server",
  "admin",
  {
    /** How long this app keeps the settings in memory before it reads them again. */
    settingsCacheSeconds: int(30, 1, 3_600),
    /** How long one settings read may take before the last known values are used. */
    settingsReadTimeoutMs: int(3_000, 100, 60_000),
    turnstileTimeoutMs: int(5_000, 100, 120_000),
    storageRequestTimeoutMs: int(10_000, 100, 600_000),
    /** How long the list of added storages is kept in memory, so finding a file's address does not read the database. */
    storageListCacheSeconds: int(30, 0, 3_600),
    /** How long cleanup remembers its settings before it reads them again. */
    cleanupRereadSeconds: int(60, 1, 3_600),
    usageRetryMinSeconds: int(5, 1, 3_600),
    usageRetryMaxSeconds: int(60, 1, 3_600),
    /** Time before the first usage counters are written after the app starts. */
    usageFirstFlushSeconds: int(10, 1, 3_600),
    /** How long browsers and the CDN may reuse public read answers (health, station settings). */
    publicCacheMaxAgeSeconds: int(5, 0, 86_400),
    publicCacheStaleSeconds: int(10, 0, 86_400),
    /**
     * The Node host's in-memory store of public answers: most answers kept, and most bytes they may take together.
     * `0` in either stores nothing. Each instance keeps its own. Cloudflare uses its own cache instead.
     */
    answerCacheMaxEntries: int(500, 0, 100_000),
    answerCacheMaxBytes: int(8_000_000, 0, 500_000_000),
    /** How long browsers and CDNs may reuse a file served from the Node host's disk. Such a file never changes. */
    localMediaCacheSeconds: int(31_536_000, 0, 31_536_000),
    /** How far a session or sign-in token's clock may differ from ours. */
    tokenClockSkewSeconds: int(30, 0, 3_600),
  },
  (v) => v.usageRetryMinSeconds <= v.usageRetryMaxSeconds,
);

/**
 * Cross-origin access and request size (group 5), enforced for every route by the shared route
 * code (`worker/http/`). The size floor keeps the admin able to save settings again after a typo.
 */
export const HTTP_GROUP = defineGroup("http", "admin", {
  /**
   * Sites other than this one that may call routes needing sign-in from a browser, as exact
   * origins. Public read routes answer any site and are not affected. Empty: none.
   */
  allowedOrigins: originList([], 50),
  /** Largest request body accepted, in bytes. A starting value, not validated against real traffic. */
  maxBodyBytes: int(65_536, 4_096, 16_777_216),
  /** How long a browser may remember an allowed cross-origin check before asking again, in seconds. */
  preflightMaxAgeSeconds: int(600, 0, 86_400),
});

/** Studio command limits (group 14). */
export const STUDIO_PROTOCOL_GROUP = defineGroup("studioProtocol", "public", {
  /** Recent commands kept so a late listener can catch up. */
  // The log is one database row, and D1 caps a row at 2,000,000 bytes, so the ceiling keeps a save possible.
  logMaxEntries: int(DEFAULT_STUDIO_LOG_MAX_ENTRIES, 1, 2_000),
  maxTextLength: int(STUDIO_MAX_TEXT_LENGTH, 1, 10_000),
  maxIdLength: int(STUDIO_MAX_ID_LENGTH, 1, 1_024),
  /** Furthest ahead (ms) a studio command may ask listeners to apply it. */
  maxApplyAheadMs: int(DEFAULT_STUDIO_MAX_APPLY_AHEAD_MS, 0, 60_000),
  /** Tries to save a command when other requests change the same session at once, before the DJ is told it is busy. */
  commandSaveAttempts: int(5, 1, 50),
  /** Seconds the public sync answer may be stored and reused. `0`: never stored. UNVALIDATED. */
  syncCacheSeconds: int(2, 0, 60),
  /** Seconds a listener waits between two sync reads while a show is live. Every read counts as a request. UNVALIDATED. */
  livePollSeconds: int(5, 1, 60),
  /**
   * Seconds between a DJ's skip or queue change and the moment listeners hear it, so their players learn of it first.
   * UNVALIDATED.
   */
  queueDelaySeconds: int(12, 1, 60),
  /**
   * Seconds listeners run behind the DJ desk, so their players have heard of a deck or crossfader change before it
   * takes effect. Longer than one poll plus the stored answer. UNVALIDATED.
   */
  deskDelaySeconds: int(8, 1, 60),
  /** How far a listener's or the DJ's deck may wander before it is moved. A move is heard. UNVALIDATED. */
  deskDriftMs: int(400, 50, 5_000),
  /** While the DJ moves a fader, its newest value is sent this often (ms). Every send counts as a request. UNVALIDATED. */
  deskSendEveryMs: int(500, 100, 5_000),
  /** The same while no show is live. UNVALIDATED. */
  idlePollSeconds: int(60, 5, 3_600),
  /** Most recent commands sent with each sync answer; the snapshot already holds the state they led to. */
  syncMaxCommands: int(60, 0, 200),
});

export const SETTINGS_GROUPS = {
  voice: VOICE_GROUP,
  rateLimits: RATE_LIMITS_GROUP,
  trash: TRASH_GROUP,
  backups: BACKUPS_GROUP,
  http: HTTP_GROUP,
  studioLease: STUDIO_LEASE_GROUP,
  playback: PLAYBACK_GROUP,
  driftServo: DRIFT_SERVO_GROUP,
  deviceTiers: DEVICE_TIERS_GROUP,
  transitions: TRANSITIONS_GROUP,
  loudness: LOUDNESS_GROUP,
  voiceBed: VOICE_BED_GROUP,
  trackSelection: TRACK_SELECTION_GROUP,
  clocks: CLOCKS_GROUP,
  server: SERVER_GROUP,
  studioProtocol: STUDIO_PROTOCOL_GROUP,
  tabOwnership: TAB_OWNERSHIP_GROUP,
  security: SECURITY_GROUP,
  accounts: ACCOUNTS_GROUP,
  storage: STORAGE_GROUP,
  audit: AUDIT_GROUP,
  library: LIBRARY_GROUP,
  playlists: PLAYLISTS_GROUP,
  rotation: ROTATION_GROUP,
  prepare: PREPARE_GROUP,
  schedule: SCHEDULE_GROUP,
  autoDj: AUTO_DJ_GROUP,
  station: STATION_GROUP,
  appearance: APPEARANCE_GROUP,
  homepage: HOMEPAGE_GROUP,
  player: PLAYER_GROUP,
  listenerVoice: LISTENER_VOICE_GROUP,
  embed: EMBED_GROUP,
  images: IMAGES_GROUP,
  updates: UPDATES_GROUP,
  studioDefaults: STUDIO_DEFAULTS_GROUP,
  history: HISTORY_GROUP,
  replays: REPLAYS_GROUP,
  screenTiming: SCREEN_TIMING_GROUP,
  modules: MODULES_GROUP,
} as const;

export { publicCacheControl, type ServerSettings } from "./cacheControl";

export type SettingsGroupKey = keyof typeof SETTINGS_GROUPS;

/** The values of one group, by key. */
export type SettingsOf<K extends SettingsGroupKey> = (typeof SETTINGS_GROUPS)[K] extends SettingsGroup<infer T> ? T : never;

export const SETTINGS_GROUP_KEYS = Object.keys(SETTINGS_GROUPS) as readonly SettingsGroupKey[];

export type { GroupValues };
