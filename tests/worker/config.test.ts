import { describe, expect, it } from "vitest";
import { ConfigError, parseAppConfig } from "../../worker/config";

const VOICE = {
  CLOUDFLARE_VOICE_ACCOUNT_ID: "acct",
  CLOUDFLARE_VOICE_APP_ID: "app",
  CLOUDFLARE_VOICE_API_TOKEN: "token",
  CLOUDFLARE_VOICE_PRESET_HOST: "p-host",
  CLOUDFLARE_VOICE_PRESET_COHOST: "p-cohost",
  CLOUDFLARE_VOICE_PRESET_GUEST: "p-guest",
  CLOUDFLARE_VOICE_PRESET_LISTENER: "p-listener",
};

describe("parseAppConfig", () => {
  it("starts from an empty source with safe defaults and no optional service", () => {
    expect(parseAppConfig({})).toEqual({
      session: { secret: null, cookieName: "euno_session", ttlSeconds: 86_400, secure: true },
      crossOriginSso: null,
      externalSignIn: null,
      botCheck: null,
      botCheckOff: false,
      ipHashSalt: null,
      setupCode: null,
      databaseMaxBatchSize: null,
      voice: null,
      pbkdf2IterationsCeiling: null,
    });
  });

  it("reads the host's password-hashing ceiling and rejects a bad one", () => {
    expect(parseAppConfig({ PBKDF2_ITERATIONS_CEILING: "100000" }).pbkdf2IterationsCeiling).toBe(100_000);
    expect(() => parseAppConfig({ PBKDF2_ITERATIONS_CEILING: "0" })).toThrow(ConfigError);
  });

  it("reads every setting, trims values and treats blank as unset", () => {
    const config = parseAppConfig({
      SESSION_SECRET: "  s3cret-value  ",
      SESSION_COOKIE_NAME: "  ",
      SESSION_TTL_SECONDS: "3600",
      SESSION_COOKIE_SECURE: "false",
      CROSS_ORIGIN_SSO_SECRET: "sso",
      CROSS_ORIGIN_SSO_ISSUER: "iss",
      CROSS_ORIGIN_SSO_AUDIENCE: "aud",
      IP_HASH_SALT: "salt",
      SETUP_CODE: "  my setup code  ",
      DB_MAX_BATCH_SIZE: "50",
      ...VOICE,
    });
    expect(config.session).toEqual({ secret: "s3cret-value", cookieName: "euno_session", ttlSeconds: 3600, secure: false });
    expect(config.crossOriginSso).toEqual({ secret: "sso", issuer: "iss", audience: "aud" });
    expect(config.ipHashSalt).toBe("salt");
    expect(config.setupCode).toBe("my setup code");
    expect(config.databaseMaxBatchSize).toBe(50);
    expect(config.voice?.cloudflare).toEqual({
      accountId: "acct", appId: "app", apiToken: "token",
      presets: { host: "p-host", cohost: "p-cohost", guest: "p-guest", listener: "p-listener" },
    });
  });

  it("defaults the SSO issuer and audience when only the secret is set", () => {
    expect(parseAppConfig({ CROSS_ORIGIN_SSO_SECRET: "sso" }).crossOriginSso).toEqual({ secret: "sso", issuer: "euno", audience: "euno-api" });
  });

  it.each(["0", "-1", "1.5", "abc", "1e3", "9007199254740993"])("rejects DB_MAX_BATCH_SIZE=%s", (value) => {
    expect(() => parseAppConfig({ DB_MAX_BATCH_SIZE: value })).toThrow(ConfigError);
    expect(() => parseAppConfig({ DB_MAX_BATCH_SIZE: value })).toThrow("DB_MAX_BATCH_SIZE");
  });

  it("rejects a bad session lifetime and a bad cookie flag by name", () => {
    expect(() => parseAppConfig({ SESSION_TTL_SECONDS: "0" })).toThrow("SESSION_TTL_SECONDS");
    expect(() => parseAppConfig({ SESSION_TTL_SECONDS: "31536001" })).toThrow("at most 31536000");
    expect(parseAppConfig({ SESSION_TTL_SECONDS: "31536000" }).session.ttlSeconds).toBe(31_536_000);
    expect(() => parseAppConfig({ SESSION_COOKIE_SECURE: "yes" })).toThrow('SESSION_COOKIE_SECURE must be "true" or "false"');
  });

  it("fails at start when voice is only partly set up, and names what is missing", () => {
    const partial: Record<string, string> = { ...VOICE };
    delete partial.CLOUDFLARE_VOICE_API_TOKEN;
    delete partial.CLOUDFLARE_VOICE_PRESET_GUEST;
    expect(() => parseAppConfig(partial)).toThrow(
      "Cloudflare voice is partly set up; also set: CLOUDFLARE_VOICE_API_TOKEN, CLOUDFLARE_VOICE_PRESET_GUEST",
    );
    expect(() => parseAppConfig({ ...VOICE, CLOUDFLARE_VOICE_APP_ID: "  " })).toThrow("CLOUDFLARE_VOICE_APP_ID");
  });
});

describe("parseAppConfig voice providers", () => {
  it("sets up Daily from one API key and LiveKit from its three values, and is off when none is set", () => {
    expect(parseAppConfig({}).voice).toBeNull();
    expect(parseAppConfig({ DAILY_API_KEY: "  key " }).voice).toEqual({ cloudflare: null, daily: { apiKey: "key" }, livekit: null });
    expect(parseAppConfig({ DAILY_API_KEY: " " }).voice).toBeNull();
    expect(parseAppConfig({ LIVEKIT_URL: "wss://x", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s" }).voice).toEqual({
      cloudflare: null, daily: null, livekit: { url: "wss://x", apiKey: "k", apiSecret: "s" },
    });
  });

  it("fails at start when LiveKit is only partly set up, and names what is missing", () => {
    expect(() => parseAppConfig({ LIVEKIT_URL: "wss://x" })).toThrow("LIVEKIT_API_KEY, LIVEKIT_API_SECRET");
    expect(() => parseAppConfig({ LIVEKIT_API_SECRET: "s", LIVEKIT_API_KEY: "k" })).toThrow("LIVEKIT_URL");
  });
});
