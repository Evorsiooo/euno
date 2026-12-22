import { ConfigError, read, type ConfigSource } from "./configSource";

/** The two Turnstile keys. The site key is public; the secret key stays on the server. */
export interface BotCheckConfig {
  readonly siteKey: string;
  readonly secretKey: string;
}

/** Both keys or neither. Without them the admin's bot check switch does nothing. */
export function parseBotCheck(source: ConfigSource): BotCheckConfig | null {
  const siteKey = read(source, "TURNSTILE_SITE_KEY");
  const secretKey = read(source, "TURNSTILE_SECRET_KEY");
  if (siteKey === null && secretKey === null) return null;
  if (siteKey === null || secretKey === null) {
    throw new ConfigError("The bot check is partly set up; set both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY");
  }
  return { siteKey, secretKey };
}
