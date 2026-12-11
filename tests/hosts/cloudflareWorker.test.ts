import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class DurableObject<TEnv = unknown> {
    constructor(protected readonly ctx: DurableObjectState, protected readonly env: TEnv) {}
  },
}));

import { AuthConfigError, WebCryptoAuthProvider } from "../../platform/adapters/auth";
import { ConfigError } from "../../worker/config";
import host from "../../hosts/cloudflare/worker";

const STRONG_SESSION_SECRET = "euno-session-secret-0123456789abcdef";

interface Fake {
  readonly env: Env;
  readonly assets: ReturnType<typeof vi.fn>;
  readonly usageAdds: unknown[];
}

function makeEnv(vars: Record<string, string> = {}, omit: readonly string[] = []): Fake {
  const usageAdds: unknown[] = [];
  const assets = vi.fn(async () => new Response("asset"));
  const stub = {
    addUsage: async (increments: unknown) => { usageAdds.push(increments); },
    readCurrentUsage: async () => [],
    checkAndIncrementRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() + 1_000 }),
  };
  const full: Record<string, unknown> = {
    // An empty database: no saved settings, so every setting keeps its seed default.
    // The only stored account is the admin "a" the cookie test signs in as (the account re-check reads it).
    DB: {
      prepare: (sql: string) => ({
        bind: () => ({
          all: async () => ({
            results: sql.includes("FROM users")
              ? [{ id: "a", username: "a", password_hash: "x", role: "admin", channels_json: '"all"', created_at_utc_ms: 0, updated_at_utc_ms: 0 }]
              : [],
            meta: {},
          }),
          run: async () => ({ meta: {} }),
        }),
      }),
    },
    MEDIA_PRIMARY: {},
    COORDINATOR: { getByName: () => stub },
    ASSETS: { fetch: assets },
    ...vars,
  };
  for (const key of omit) delete full[key];
  return { env: full as unknown as Env, assets, usageAdds };
}

function makeCtx() {
  const pending: Promise<unknown>[] = [];
  return { ctx: { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as unknown as ExecutionContext, settle: () => Promise.all(pending) };
}

describe("Cloudflare host entry", () => {
  it("fails with a plain message listing every missing binding", async () => {
    const { env } = makeEnv({}, ["DB", "COORDINATOR"]);
    await expect(host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx)).rejects.toThrow(
      "Missing required Cloudflare bindings: DB, COORDINATOR",
    );
    const noAssets = makeEnv({ ASSETS: "not-a-fetcher" });
    await expect(host.fetch(new Request("https://euno.test/"), noAssets.env, makeCtx().ctx)).rejects.toThrow("ASSETS");
  });

  it("fails at start on a bad setting or a weak secret instead of serving", async () => {
    await expect(host.fetch(new Request("https://euno.test/api/health"), makeEnv({ DB_MAX_BATCH_SIZE: "0" }).env, makeCtx().ctx)).rejects.toThrow(ConfigError);
    await expect(host.fetch(new Request("https://euno.test/api/health"), makeEnv({ SESSION_SECRET: "too-short" }).env, makeCtx().ctx)).rejects.toThrow(AuthConfigError);
  });

  it("sends /api/ to the shared app and everything else to static assets", async () => {
    const { env, assets } = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET });
    const { ctx } = makeCtx();
    const health = await host.fetch(new Request("https://euno.test/api/health"), env, ctx);
    expect(health.status).toBe(200);
    expect(assets).not.toHaveBeenCalled();
    const page = await host.fetch(new Request("https://euno.test/listen"), env, ctx);
    expect(await page.text()).toBe("asset");
    expect(assets).toHaveBeenCalledTimes(1);
  });

  it("counts every invocation as a Worker request and flushes after the response", async () => {
    const { env, usageAdds } = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET });
    const { ctx, settle } = makeCtx();
    await host.fetch(new Request("https://euno.test/api/health"), env, ctx);
    await settle();
    expect(JSON.stringify(usageAdds)).toContain("cloudflare-workers");
    expect(JSON.stringify(usageAdds)).toContain("http.requests");
  });

  it("counts static-page invocations too", async () => {
    const { env, usageAdds } = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET });
    const { ctx, settle } = makeCtx();
    await host.fetch(new Request("https://euno.test/listen"), env, ctx);
    await settle();
    expect(JSON.stringify(usageAdds)).toContain("http.requests");
  });

  it("uses the configured session cookie name", async () => {
    const { env } = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET, SESSION_COOKIE_NAME: "custom_session" });
    const provider = new WebCryptoAuthProvider({ session: { cookieName: "custom_session", sessionSecret: STRONG_SESSION_SECRET, ttlSeconds: 60, secure: true, sameSite: "Lax", path: "/" } });
    const cookie = (await provider.issueSessionCookie({ userId: "a", role: "admin", channels: { kind: "all" } })).split(";")[0] ?? "";
    const res = await host.fetch(new Request("https://euno.test/api/admin/ping", { headers: { cookie } }), env, makeCtx().ctx);
    expect(res.status).toBe(200);
  });

  it("builds its services once per environment", async () => {
    const { env } = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { env: noSecret } = makeEnv({});
      await host.fetch(new Request("https://euno.test/api/health"), noSecret, makeCtx().ctx);
      await host.fetch(new Request("https://euno.test/api/health"), noSecret, makeCtx().ctx);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
    expect((await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx)).status).toBe(200);
  });

  it("only passes plain-text settings through: a binding that shares a setting's name is ignored", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { env } = makeEnv({ SESSION_SECRET: {} as unknown as string });
      const res = await host.fetch(new Request("https://euno.test/api/admin/ping"), env, makeCtx().ctx);
      expect(res.status).toBe(401);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
    const { env: ssoWeak } = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET, CROSS_ORIGIN_SSO_SECRET: "short" });
    await expect(host.fetch(new Request("https://euno.test/api/health"), ssoWeak, makeCtx().ctx)).rejects.toThrow(AuthConfigError);
  });

  it("a bad setting stops static pages too, and keeps failing until it is fixed", async () => {
    const { env, assets } = makeEnv({ SESSION_COOKIE_SECURE: "maybe" });
    for (let i = 0; i < 2; i += 1) {
      await expect(host.fetch(new Request("https://euno.test/listen"), env, makeCtx().ctx)).rejects.toThrow(ConfigError);
    }
    expect(assets).not.toHaveBeenCalled();
  });
});
