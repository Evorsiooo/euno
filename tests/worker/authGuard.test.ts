import { describe, expect, it, vi } from "vitest";
import { AuthConfigError } from "../../platform/adapters/auth";
import { createWorkerRuntimeDeps, ensureAuthConfigured, type ChannelCoordinator } from "../../worker";

const STRONG_SESSION_SECRET = "euno-session-secret-0123456789abcdef";
const STRONG_SSO_SECRET = "euno-cross-origin-sso-0123456789abcdef";

function makeTestEnv(vars: Record<string, string> = {}): Env {
  const base: Env = {
    DB: {} as D1Database, MEDIA_PRIMARY: {} as R2Bucket,
    COORDINATOR: {} as DurableObjectNamespace<ChannelCoordinator>,
    ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher,
  };
  return Object.assign(base, vars);
}

vi.mock("cloudflare:workers", () => ({
  DurableObject: class DurableObject<TEnv = unknown> {
    constructor(protected readonly ctx: DurableObjectState, protected readonly env: TEnv) {}
  },
}));

describe("worker auth startup guard", () => {
  it("fails loudly on a weak SESSION_SECRET at the request guard, warns when it is unset, and namespaces SSO principals", async () => {
    expect(() => ensureAuthConfigured(makeTestEnv({ SESSION_SECRET: "too-short" }))).toThrow(AuthConfigError);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const unset = makeTestEnv({});
      expect(() => ensureAuthConfigured(unset)).not.toThrow();
      expect(() => ensureAuthConfigured(unset)).not.toThrow();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
    expect(() => ensureAuthConfigured(makeTestEnv({ SESSION_SECRET: STRONG_SESSION_SECRET }))).not.toThrow();

    const b64 = (v: string | Uint8Array): string =>
      btoa(typeof v === "string" ? v : String.fromCharCode(...v)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const nowSec = Math.trunc(Date.now() / 1_000);
    const signingInput = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({
      iss: "euno", aud: "euno-api", sub: "dj-1", role: "dj", allowedChannelIds: ["default"], iat: nowSec - 5, nbf: nowSec - 5, exp: nowSec + 120,
    }))}`;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(STRONG_SSO_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingInput)));
    const auth = await createWorkerRuntimeDeps().authenticate(
      new Request("https://euno.test/api/studio/lease/acquire", { headers: { authorization: `Bearer ${signingInput}.${b64(sig)}` } }),
      makeTestEnv({ SESSION_SECRET: STRONG_SESSION_SECRET, CROSS_ORIGIN_SSO_SECRET: STRONG_SSO_SECRET }),
    );
    expect(auth.principal?.userId).toBe("sso:dj-1");
  });
});
