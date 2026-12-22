import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OAuthSignIn, roleFor } from "../../platform/adapters/auth/OAuthSignIn";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

/**
 * Sign-in at an outside provider and the token hand-over from another website (ADR 0004 decision 4). The provider here is a
 * small local server that checks what RFC 6749 and RFC 7636 require of the client; no real provider is contacted.
 */
const SESSION = "euno-session-secret-0123456789abcdef";
const SSO_SECRET = "euno-cross-origin-sso-0123456789abcdef";

let server: Server;
let issuer = "";
/** The challenge each code was issued for, as a provider would remember it. */
const codes = new Map<string, string>();
let person: Record<string, unknown> = { sub: "p-1" };
let tokenRequests: { authorization: string | undefined; form: URLSearchParams }[] = [];

const sha = async (value: string): Promise<string> =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

beforeAll(async () => {
  server = createServer((req, res) => {
    const send = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/.well-known/openid-configuration") {
      return void send(200, { authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, userinfo_endpoint: `${issuer}/userinfo` });
    }
    // Like providers that refuse a request with no User-Agent.
    if (req.url === "/userinfo") return void send(req.headers.authorization === "Bearer access-1" && req.headers["user-agent"] === "euno-sign-in" ? 200 : 401, person);
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const form = new URLSearchParams(body);
      tokenRequests.push({ authorization: req.headers.authorization, form });
      void sha(form.get("code_verifier") ?? "").then((challenge) =>
        codes.get(form.get("code") ?? "") === challenge && codes.delete(form.get("code") ?? "") ? send(200, { access_token: "access-1" }) : send(400, { error: "invalid_grant" }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

const env = (over: Record<string, string> = {}) => ({
  SESSION_SECRET: SESSION,
  CROSS_ORIGIN_SSO_SECRET: SSO_SECRET,
  OAUTH_CLIENT_ID: "euno client",
  OAUTH_CLIENT_SECRET: "s3cret:with colon",
  OAUTH_ISSUER: issuer,
  OAUTH_LABEL: "Station account",
  OAUTH_ADMIN_VALUES: "boss",
  OAUTH_DJ_VALUES: "p-1, p-2",
  ...over,
});

function build(over: Record<string, string> = {}) {
  const app = createApp(makeServices(), parseAppConfig(env(over)));
  return (path: string, init: RequestInit = {}) => app.request(`https://euno.test${path}`, init);
}

const cookiePair = (res: Response, name: string): string => res.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => c.startsWith(`${name}=`)) ?? "";

/** Starts at Euno, lets the "provider" issue a code for the challenge it was shown, and comes back. */
async function signIn(call: ReturnType<typeof build>, back: (state: string, code: string) => string = (state, code) => `code=${code}&state=${state}`) {
  const started = await call("/api/auth/external/start");
  const there = new URL(started.headers.get("location")!);
  codes.set("code-1", there.searchParams.get("code_challenge")!);
  const attempt = cookiePair(started, "__Host-euno_attempt");
  const returned = await call(`/api/auth/external/callback?${back(there.searchParams.get("state")!, "code-1")}&session_state=extra`, { headers: { cookie: attempt } });
  return { started, there, returned, attempt };
}

const whoAmI = async (call: ReturnType<typeof build>, res: Response) =>
  (await (await call("/api/auth/session", { headers: { cookie: cookiePair(res, "euno_session") } })).json<{ user?: { username: string | null; role: string } }>()).user;

describe("sign-in at an outside provider", () => {
  it("sends the person there with PKCE and comes back signed in with the role the settings give", async () => {
    tokenRequests = [];
    person = { sub: "p-1" };
    const call = build();
    const { started, there, returned } = await signIn(call);
    expect(started.status).toBe(302);
    expect(there.origin + there.pathname).toBe(`${issuer}/authorize`);
    expect(Object.fromEntries(there.searchParams)).toMatchObject({ response_type: "code", client_id: "euno client", redirect_uri: "https://euno.test/api/auth/external/callback", scope: "openid profile", code_challenge_method: "S256" });
    expect(returned.headers.get("location")).toBe("/sign-in?done=1");
    expect(tokenRequests[0]!.authorization).toBe(`Basic ${btoa("euno+client:s3cret%3Awith+colon")}`);
    expect(await whoAmI(call, returned)).toEqual({ username: null, role: "dj" });
  });

  it("gives admin to a listed admin and listener to anyone on neither list", async () => {
    const call = build();
    for (const [sub, role] of [["boss", "admin"], ["stranger", "listener"]]) {
      person = { sub };
      expect((await whoAmI(call, (await signIn(call)).returned))?.role).toBe(role);
    }
  });

  it("refuses a wrong or missing state, a missing attempt cookie, and a code the provider does not accept", async () => {
    person = { sub: "boss" };
    const call = build();
    for (const back of [() => "code=code-1&state=other", (state: string) => `state=${state}`, (state: string) => `code=unknown&state=${state}`]) {
      const { returned } = await signIn(call, back);
      expect(returned.headers.get("location")).toBe("/sign-in?failed=1");
      expect(cookiePair(returned, "euno_session")).toBe("");
    }
    const noCookie = await call("/api/auth/external/callback?code=code-1&state=anything");
    expect(noCookie.headers.get("location")).toBe("/sign-in?failed=1");
  });

  it("offers its button text on the public rules read, and nothing when no provider is set up", async () => {
    const external = async (call: ReturnType<typeof build>) => (await (await call("/api/auth/rules")).json<{ external: unknown }>()).external;
    expect(await external(build())).toEqual({ label: "Station account" });
    const none = createApp(makeServices(), parseAppConfig({ SESSION_SECRET: SESSION }));
    expect((await (await none.request("https://euno.test/api/auth/rules")).json<{ external: unknown }>()).external).toBeNull();
    expect((await none.request("https://euno.test/api/auth/external/start")).headers.get("location")).toBe("/sign-in?failed=1");
  });

  it("works with a plain OAuth provider given by its three addresses, and a number for an id", async () => {
    person = { id: 42 };
    const call = build({ OAUTH_ISSUER: "", OAUTH_AUTHORIZE_URL: `${issuer}/authorize`, OAUTH_TOKEN_URL: `${issuer}/token`, OAUTH_USERINFO_URL: `${issuer}/userinfo`, OAUTH_ID_CLAIM: "id", OAUTH_ADMIN_VALUES: "42" });
    expect((await whoAmI(call, (await signIn(call)).returned))?.role).toBe("admin");
  });

  it("fails plainly when the provider cannot be reached, and reads a list of groups for the role", async () => {
    const down = new OAuthSignIn({
      settings: parseAppConfig(env()).externalSignIn!,
      fetch: () => Promise.reject(new Error("down")),
      timeoutSeconds: async () => 1,
      log: () => undefined,
    });
    expect(await down.begin({ redirectUri: "x", state: "s", codeChallenge: "c" })).toBeNull();
    expect(roleFor(["x", "djs"], { adminValues: ["admins"], djValues: ["djs"] })).toBe("dj");
  });

  it("refuses to start half set up or with an address that is not https", () => {
    const broken: Record<string, string>[] = [{ OAUTH_CLIENT_ID: "" }, { OAUTH_ISSUER: "" }, { OAUTH_ISSUER: "http://provider.example" }, { OAUTH_REDIRECT_URL: "ftp://x" }];
    for (const over of broken) {
      expect(() => parseAppConfig(env(over)), JSON.stringify(over)).toThrow();
    }
  });
});

describe("hand-over from the station owner's other website", () => {
  const b64 = (v: string) => btoa(v).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  async function token(claims: Record<string, unknown> = {}): Promise<string> {
    const now = Math.trunc(Date.now() / 1_000);
    const input = `${b64(JSON.stringify({ alg: "HS256" }))}.${b64(JSON.stringify({ iss: "euno", aud: "euno-api", sub: "u1", role: "dj", channels: ["default"], iat: now - 5, exp: now + 120, ...claims }))}`;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SSO_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return `${input}.${b64(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input)))))}`;
  }
  const post = (call: ReturnType<typeof build>, body: unknown, type = "application/json") =>
    call("/api/auth/sso", { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) });

  it("turns a signed token into a session that ends no later than the token", async () => {
    const call = build();
    const res = await post(call, { token: await token() });
    expect(res.status).toBe(200);
    const maxAge = Number(/Max-Age=(\d+)/.exec(res.headers.get("set-cookie")!)![1]);
    expect(maxAge).toBeGreaterThan(100);
    expect(maxAge).toBeLessThanOrEqual(120);
    expect(await whoAmI(call, res)).toEqual({ username: null, role: "dj" });
  });

  it("refuses a bad token, a form post from another site, and everything when the secret is not set", async () => {
    expect((await post(build(), { token: "not.a.token" })).status).toBe(401);
    expect((await post(build(), { token: await token() }, "text/plain")).status).toBe(415);
    expect((await post(build({ CROSS_ORIGIN_SSO_SECRET: "" }), { token: await token() })).status).toBe(401);
  });
});
