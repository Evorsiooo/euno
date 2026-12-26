import { logError } from "./http/log";
import { OAuthSignIn, type WebCryptoAuthProvider } from "../platform/adapters/auth";
import { SECURITY_GROUP } from "../platform/settings";
import type { AppServices } from "./app";
import type { AppConfig } from "./config";
import type { ExternalAuthRuntime } from "./routes";

/** Sign-in from another website or an outside provider. Null when sessions cannot be signed (no `SESSION_SECRET`). */
export function createExternalAuthRuntime(services: AppServices, config: AppConfig, auth: WebCryptoAuthProvider | null): ExternalAuthRuntime | null {
  if (auth === null) return null;
  const security = async () => {
    try {
      return (await services.settings?.get("security")) ?? SECURITY_GROUP.defaults;
    } catch {
      // A settings failure must not lock people out: the seed values apply.
      return SECURITY_GROUP.defaults;
    }
  };
  const settings = config.externalSignIn;
  return {
    verifyHandoff: (token) => auth.verifyCrossOriginToken(token),
    provider:
      settings === null
        ? null
        : new OAuthSignIn({
            settings,
            // The addresses are typed on the website, so a host that can reach private networks guards the call.
            fetch: services.publicFetch ?? ((url, init) => fetch(url, init)),
            timeoutSeconds: async () => (await security()).externalSignInTimeoutSeconds,
            log: (detail) => logError("account_event", detail),
          }),
    redirectUri: settings?.redirectUri ?? null,
    attemptSeconds: async () => (await security()).externalSignInAttemptSeconds,
    secureCookies: config.session.secure,
    issueSessionCookie: (input) => auth.issueSessionCookie(input),
  };
}
