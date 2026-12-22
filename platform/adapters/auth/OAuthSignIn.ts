/**
 * Sign-in at an outside OAuth 2.0 or OpenID Connect provider: authorization code with PKCE, then one read of the
 * provider's user-info address. The identity comes straight from the provider over https, so no ID token is read.
 */
import type { ExternalIdentity, ExternalSignInProvider, UserRole } from "../../contracts";

/** Either an OpenID Connect issuer, whose addresses are looked up, or the three addresses of a plain OAuth provider. */
export type OAuthEndpoints =
  | { readonly issuer: string }
  | { readonly authorizeUrl: string; readonly tokenUrl: string; readonly userInfoUrl: string };

export interface OAuthSettings {
  readonly clientId: string;
  /** Null for a provider that registers Euno as a public client. */
  readonly clientSecret: string | null;
  readonly endpoints: OAuthEndpoints;
  /** Set when the address the provider sends people back to cannot be worked out from the request (a proxy). */
  readonly redirectUri: string | null;
  readonly scopes: string;
  readonly label: string;
  /** The user-info field that names the person. */
  readonly idClaim: string;
  /** The user-info field (text or list of text) compared with the two lists below. */
  readonly roleClaim: string;
  readonly adminValues: readonly string[];
  readonly djValues: readonly string[];
}

export interface OAuthSignInOptions {
  readonly settings: OAuthSettings;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly timeoutSeconds: () => Promise<number>;
  readonly log: (detail: string) => void;
}

interface Addresses {
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly userInfoUrl: string;
}

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** A person's id as text. Some providers send a number. */
const idOf = (value: unknown): string | null => (isText(value) ? value : Number.isSafeInteger(value) ? String(value) : null);

/** The role the deployer's two lists give; anyone on neither is a listener. */
export function roleFor(claim: unknown, settings: Pick<OAuthSettings, "adminValues" | "djValues">): UserRole {
  const values = (Array.isArray(claim) ? claim : [claim]).map(idOf);
  const listed = (allowed: readonly string[]) => values.some((value) => value !== null && allowed.includes(value));
  if (listed(settings.adminValues)) return "admin";
  return listed(settings.djValues) ? "dj" : "listener";
}

/** `Basic` credentials of the client (RFC 6749 section 2.3.1: each part form-encoded first). */
function basic(id: string, secret: string): string {
  const encode = (part: string) => new URLSearchParams({ v: part }).toString().slice(2);
  return `Basic ${btoa(`${encode(id)}:${encode(secret)}`)}`;
}

export class OAuthSignIn implements ExternalSignInProvider {
  private found: Addresses | null = null;

  constructor(private readonly options: OAuthSignInOptions) {}

  get label(): string {
    return this.options.settings.label;
  }

  async begin(request: { redirectUri: string; state: string; codeChallenge: string }): Promise<string | null> {
    const addresses = await this.addresses();
    if (addresses === null) return null;
    const url = new URL(addresses.authorizeUrl);
    const { clientId, scopes } = this.options.settings;
    for (const [name, value] of Object.entries({
      response_type: "code",
      client_id: clientId,
      redirect_uri: request.redirectUri,
      scope: scopes,
      state: request.state,
      code_challenge: request.codeChallenge,
      code_challenge_method: "S256",
    })) {
      url.searchParams.set(name, value);
    }
    return url.toString();
  }

  async finish(request: { redirectUri: string; code: string; codeVerifier: string }): Promise<ExternalIdentity | null> {
    const addresses = await this.addresses();
    if (addresses === null) return null;
    const token = await this.exchange(addresses.tokenUrl, request);
    if (token === null) return null;
    const person = await this.json("user info", addresses.userInfoUrl, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
    if (person === null) return null;
    const { idClaim, roleClaim } = this.options.settings;
    const subject = idOf(person[idClaim]);
    if (subject === null) {
      this.options.log("external sign-in: the user info has no id field");
      return null;
    }
    return { subject, role: roleFor(person[roleClaim], this.options.settings) };
  }

  private async exchange(tokenUrl: string, request: { redirectUri: string; code: string; codeVerifier: string }): Promise<string | null> {
    const { clientId, clientSecret } = this.options.settings;
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: request.code,
      redirect_uri: request.redirectUri,
      code_verifier: request.codeVerifier,
      ...(clientSecret === null ? { client_id: clientId } : {}),
    });
    const answer = await this.json("token", tokenUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
        ...(clientSecret === null ? {} : { authorization: basic(clientId, clientSecret) }),
      },
      body: body.toString(),
    });
    return answer !== null && isText(answer.access_token) ? answer.access_token : null;
  }

  /** The three addresses, looked up once per running copy when only an issuer is set. A failed look-up is tried again. */
  private async addresses(): Promise<Addresses | null> {
    const { endpoints } = this.options.settings;
    if (!("issuer" in endpoints)) return endpoints;
    if (this.found !== null) return this.found;
    const url = `${endpoints.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
    const document = await this.json("discovery", url, { headers: { accept: "application/json" } });
    const { authorization_endpoint: authorizeUrl, token_endpoint: tokenUrl, userinfo_endpoint: userInfoUrl } = document ?? {};
    // Https, or (a local issuer) the issuer's own address.
    const secure = (value: unknown): value is string => isText(value) && URL.canParse(value) && (new URL(value).protocol === "https:" || new URL(value).origin === new URL(endpoints.issuer).origin);
    if (!secure(authorizeUrl) || !secure(tokenUrl) || !secure(userInfoUrl)) return null;
    this.found = { authorizeUrl, tokenUrl, userInfoUrl };
    return this.found;
  }

  /** One request with the admin's time limit. Null, and a log line without any secret, on anything but a JSON object. */
  private async json(step: string, url: string, init: RequestInit): Promise<Record<string, unknown> | null> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), (await this.options.timeoutSeconds()) * 1_000);
    try {
      // Some providers refuse a request without a User-Agent. A generic one: it names no station (ADR 0004, decision 7).
      const headers = { ...(init.headers as Record<string, string>), "user-agent": "euno-sign-in" };
      const response = await this.options.fetch(url, { ...init, headers, redirect: "manual", signal: abort.signal });
      const body: unknown = response.ok ? await response.json() : null;
      if (typeof body === "object" && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
      this.options.log(`external sign-in: ${step} answered ${response.status}`);
      return null;
    } catch {
      this.options.log(`external sign-in: ${step} could not be read`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
