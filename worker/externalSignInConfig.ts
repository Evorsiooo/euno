/**
 * The outside sign-in provider's host settings (ADR 0004 decision 4). Nothing set means none. A half-set provider is a
 * start error, not a silently missing button.
 */
import type { OAuthEndpoints, OAuthSettings } from "../platform/adapters/auth";
import { ConfigError, read, type ConfigSource } from "./configSource";

const ENDPOINT_KEYS = ["OAUTH_AUTHORIZE_URL", "OAUTH_TOKEN_URL", "OAUTH_USERINFO_URL"] as const;

/** Sign-in secrets travel to these addresses, so only https will do, except on the deployer's own machine. */
function address(key: string, value: string): string {
  const url = URL.canParse(value) ? new URL(value) : null;
  const local = url?.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url === null || (url.protocol !== "https:" && !local)) throw new ConfigError(`${key} must be an https address`);
  return value;
}

function endpoints(source: ConfigSource): OAuthEndpoints {
  const issuer = read(source, "OAUTH_ISSUER");
  if (issuer !== null) return { issuer: address("OAUTH_ISSUER", issuer) };
  const [authorizeUrl, tokenUrl, userInfoUrl] = ENDPOINT_KEYS.map((key) => {
    const value = read(source, key);
    if (value === null) throw new ConfigError(`Outside sign-in needs OAUTH_ISSUER, or all of ${ENDPOINT_KEYS.join(", ")}`);
    return address(key, value);
  });
  return { authorizeUrl: authorizeUrl!, tokenUrl: tokenUrl!, userInfoUrl: userInfoUrl! };
}

const list = (source: ConfigSource, key: string): readonly string[] =>
  (read(source, key) ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0);

export function parseExternalSignIn(source: ConfigSource): OAuthSettings | null {
  const clientId = read(source, "OAUTH_CLIENT_ID");
  if (clientId === null) {
    const orphan = ["OAUTH_CLIENT_SECRET", "OAUTH_ISSUER", ...ENDPOINT_KEYS].find((key) => read(source, key) !== null);
    if (orphan !== undefined) throw new ConfigError(`${orphan} is set; also set OAUTH_CLIENT_ID`);
    return null;
  }
  const redirectUri = read(source, "OAUTH_REDIRECT_URL");
  return {
    clientId,
    clientSecret: read(source, "OAUTH_CLIENT_SECRET"),
    endpoints: endpoints(source),
    redirectUri: redirectUri === null ? null : address("OAUTH_REDIRECT_URL", redirectUri),
    scopes: read(source, "OAUTH_SCOPES") ?? "openid profile",
    label: read(source, "OAUTH_LABEL") ?? "another account",
    idClaim: read(source, "OAUTH_ID_CLAIM") ?? "sub",
    roleClaim: read(source, "OAUTH_ROLE_CLAIM") ?? read(source, "OAUTH_ID_CLAIM") ?? "sub",
    adminValues: list(source, "OAUTH_ADMIN_VALUES"),
    djValues: list(source, "OAUTH_DJ_VALUES"),
  };
}
