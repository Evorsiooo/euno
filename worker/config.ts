/**
 * The app's checked configuration (ADR 0003, decision 2).
 *
 * A host reads its own settings into a plain name-to-string map and calls
 * `parseAppConfig` once at start. The result is one checked object; a bad
 * value fails at start with a plain message that names the setting, never on
 * the first listener request. Messages go to server logs only.
 */

import type { OAuthSettings } from "../platform/adapters/auth";
import { parseBotCheck, type BotCheckConfig } from "./botCheckConfig";
import { parseExternalSignIn } from "./externalSignInConfig";
import { ConfigError, read, type ConfigSource } from "./configSource";

export { ConfigError, type ConfigSource };

export interface SessionConfig {
  /** Null keeps public routes open and every protected route closed (401). */
  readonly secret: string | null;
  readonly cookieName: string;
  readonly ttlSeconds: number;
  readonly secure: boolean;
}

export interface CrossOriginSsoSettings {
  readonly secret: string;
  readonly issuer: string;
  readonly audience: string;
}

/** Cloudflare RealtimeKit values. Works from any host (outbound HTTPS only). */
export interface CloudflareVoiceConfig {
  readonly accountId: string;
  readonly appId: string;
  readonly apiToken: string;
  readonly presets: {
    readonly host: string;
    readonly cohost: string;
    readonly guest: string;
    readonly listener: string;
  };
}

/** Daily voice values. One API key is all Daily needs (rooms carry their own address). */
export interface DailyVoiceConfig {
  readonly apiKey: string;
}

/** LiveKit Cloud voice values. */
export interface LiveKitVoiceConfig {
  readonly url: string;
  readonly apiKey: string;
  readonly apiSecret: string;
}

export interface VoiceConfig {
  readonly cloudflare: CloudflareVoiceConfig | null;
  readonly daily: DailyVoiceConfig | null;
  readonly livekit: LiveKitVoiceConfig | null;
}

export interface AppConfig {
  readonly session: SessionConfig;
  readonly crossOriginSso: CrossOriginSsoSettings | null;
  /** Null when no outside sign-in provider is set up. */
  readonly externalSignIn: OAuthSettings | null;
  /** Null when no bot check keys are set up. */
  readonly botCheck: BotCheckConfig | null;
  /** `BOT_CHECK=off` on the host: the way back in when saved bot check keys are wrong. */
  readonly botCheckOff: boolean;
  /** Salt for anonymous rate-limit keys. Null makes the app use a random one per start. */
  readonly ipHashSalt: string | null;
  /**
   * The deployer's one-time setup code: whoever knows it can create the first admin, and only
   * while no admin exists. Null switches first-admin setup off.
   */
  readonly setupCode: string | null;
  /** Largest `Database.batch()` the host's plan allows. Null keeps the adapter's own default. */
  readonly databaseMaxBatchSize: number | null;
  /** Null when no voice provider is set up: live voice is simply unavailable. */
  readonly voice: VoiceConfig | null;
  /**
   * The host's own ceiling on password-hashing rounds (Cloudflare Workers allow at most 100,000),
   * applied on top of the admin's `security` setting. Null means the host has no ceiling.
   */
  readonly pbkdf2IterationsCeiling: number | null;
}

const DEFAULT_SESSION_COOKIE_NAME = "euno_session";
const DEFAULT_SESSION_TTL_SECONDS = 86_400;
/** A safety bound on the setting (one year), so a typo cannot create sessions that never expire. */
const MAX_SESSION_TTL_SECONDS = 31_536_000;

function readPositiveInt(source: ConfigSource, key: string): number | null {
  const value = read(source, key);
  if (value === null) {
    return null;
  }
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ConfigError(`${key} must be a whole number of at least 1`);
  }
  return parsed;
}

function readSessionTtl(source: ConfigSource): number {
  const ttl = readPositiveInt(source, "SESSION_TTL_SECONDS") ?? DEFAULT_SESSION_TTL_SECONDS;
  if (ttl > MAX_SESSION_TTL_SECONDS) {
    throw new ConfigError(`SESSION_TTL_SECONDS must be at most ${MAX_SESSION_TTL_SECONDS}`);
  }
  return ttl;
}

function readBoolean(source: ConfigSource, key: string, fallback: boolean): boolean {
  const value = read(source, key);
  if (value === null) {
    return fallback;
  }
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  throw new ConfigError(`${key} must be "true" or "false"`);
}

function parseSso(source: ConfigSource): CrossOriginSsoSettings | null {
  const secret = read(source, "CROSS_ORIGIN_SSO_SECRET");
  if (secret === null) {
    return null;
  }
  return {
    secret,
    issuer: read(source, "CROSS_ORIGIN_SSO_ISSUER") ?? "euno",
    audience: read(source, "CROSS_ORIGIN_SSO_AUDIENCE") ?? "euno-api",
  };
}

const CLOUDFLARE_VOICE_KEYS = [
  "CLOUDFLARE_VOICE_ACCOUNT_ID",
  "CLOUDFLARE_VOICE_APP_ID",
  "CLOUDFLARE_VOICE_API_TOKEN",
  "CLOUDFLARE_VOICE_PRESET_HOST",
  "CLOUDFLARE_VOICE_PRESET_COHOST",
  "CLOUDFLARE_VOICE_PRESET_GUEST",
  "CLOUDFLARE_VOICE_PRESET_LISTENER",
] as const;

/** All seven values or none. A half-set provider is a start error, not a silent "no voice". */
function parseCloudflareVoice(source: ConfigSource): CloudflareVoiceConfig | null {
  const missing = CLOUDFLARE_VOICE_KEYS.filter((key) => read(source, key) === null);
  if (missing.length === CLOUDFLARE_VOICE_KEYS.length) {
    return null;
  }
  if (missing.length > 0) {
    throw new ConfigError(`Cloudflare voice is partly set up; also set: ${missing.join(", ")}`);
  }
  const value = (key: (typeof CLOUDFLARE_VOICE_KEYS)[number]): string => read(source, key) ?? "";
  return {
    accountId: value("CLOUDFLARE_VOICE_ACCOUNT_ID"),
    appId: value("CLOUDFLARE_VOICE_APP_ID"),
    apiToken: value("CLOUDFLARE_VOICE_API_TOKEN"),
    presets: {
      host: value("CLOUDFLARE_VOICE_PRESET_HOST"),
      cohost: value("CLOUDFLARE_VOICE_PRESET_COHOST"),
      guest: value("CLOUDFLARE_VOICE_PRESET_GUEST"),
      listener: value("CLOUDFLARE_VOICE_PRESET_LISTENER"),
    },
  };
}

const LIVEKIT_VOICE_KEYS = ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"] as const;

/** All three values or none, like Cloudflare voice. */
function parseLiveKitVoice(source: ConfigSource): LiveKitVoiceConfig | null {
  const missing = LIVEKIT_VOICE_KEYS.filter((key) => read(source, key) === null);
  if (missing.length === LIVEKIT_VOICE_KEYS.length) {
    return null;
  }
  if (missing.length > 0) {
    throw new ConfigError(`LiveKit voice is partly set up; also set: ${missing.join(", ")}`);
  }
  return {
    url: read(source, "LIVEKIT_URL") ?? "",
    apiKey: read(source, "LIVEKIT_API_KEY") ?? "",
    apiSecret: read(source, "LIVEKIT_API_SECRET") ?? "",
  };
}

function parseDailyVoice(source: ConfigSource): DailyVoiceConfig | null {
  const apiKey = read(source, "DAILY_API_KEY");
  return apiKey === null ? null : { apiKey };
}

/** Reads and checks every setting. Throws `ConfigError` with a plain message on the first bad value. */
export function parseAppConfig(source: ConfigSource): AppConfig {
  const voice: VoiceConfig = {
    cloudflare: parseCloudflareVoice(source),
    daily: parseDailyVoice(source),
    livekit: parseLiveKitVoice(source),
  };
  return {
    session: {
      secret: read(source, "SESSION_SECRET"),
      cookieName: read(source, "SESSION_COOKIE_NAME") ?? DEFAULT_SESSION_COOKIE_NAME,
      ttlSeconds: readSessionTtl(source),
      secure: readBoolean(source, "SESSION_COOKIE_SECURE", true),
    },
    crossOriginSso: parseSso(source),
    externalSignIn: parseExternalSignIn(source),
    botCheck: parseBotCheck(source),
    botCheckOff: read(source, "BOT_CHECK") === "off",
    ipHashSalt: read(source, "IP_HASH_SALT"),
    setupCode: read(source, "SETUP_CODE"),
    databaseMaxBatchSize: readPositiveInt(source, "DB_MAX_BATCH_SIZE"),
    voice: voice.cloudflare === null && voice.daily === null && voice.livekit === null ? null : voice,
    pbkdf2IterationsCeiling: readPositiveInt(source, "PBKDF2_ITERATIONS_CEILING"),
  };
}
