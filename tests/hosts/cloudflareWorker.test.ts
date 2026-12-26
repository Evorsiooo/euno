import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class DurableObject<TEnv = unknown> {
    constructor(protected readonly ctx: DurableObjectState, protected readonly env: TEnv) {}
  },
}));

import { SERVER_MODULES } from "../../modules/server";
import { moduleMigrations } from "../../worker/modules";
import { AuthConfigError, WebCryptoAuthProvider } from "../../platform/adapters/auth";
import { ConfigError } from "../../worker/config";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { FakeD1 } from "./fakeD1";
import host from "../../hosts/cloudflare/worker";

const STRONG_SESSION_SECRET = "euno-session-secret-0123456789abcdef";

interface Fake {
  readonly db: FakeD1;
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
  const db = new FakeD1();
  const full: Record<string, unknown> = {
    // A real, empty SQLite database: the host migrates it on the first request.
    DB: db,
    COORDINATOR: { getByName: () => stub },
    ASSETS: { fetch: assets },
    ...vars,
  };
  for (const key of omit) delete full[key];
  return { env: full as unknown as Env, assets, usageAdds, db };
}

/** The account the cookie tests sign in as (the account re-check reads it). */
function seedAdmin(db: FakeD1): void {
  db.sqlite
    .prepare("INSERT INTO users (id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms) VALUES ('a', 'a', 'x', 'admin', '\"all\"', 0, 0)")
    .run();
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
    const { env, db } = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET, SESSION_COOKIE_NAME: "custom_session" });
    await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx);
    seedAdmin(db);
    const provider = new WebCryptoAuthProvider({ session: { cookieName: "custom_session", sessionSecret: STRONG_SESSION_SECRET, ttlSeconds: 60, secure: true, sameSite: "Lax", path: "/" } });
    const cookie = (await provider.issueSessionCookie({ userId: "a", role: "admin", channels: { kind: "all" } })).split(";")[0] ?? "";
    const res = await host.fetch(new Request("https://euno.test/api/admin/ping", { headers: { cookie } }), env, makeCtx().ctx);
    expect(res.status).toBe(200);
  });

  it("builds its services once per environment", async () => {
    const { env, db } = makeEnv({});
    await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx);
    await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx);
    const migrations = db.sqlite.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get() as { n: number };
    expect(migrations.n).toBe(BUNDLED_MIGRATIONS.length + moduleMigrations(SERVER_MODULES).length);
  });

  it("migrates an empty database and makes its own secrets on the first request, then reuses them", async () => {
    const { env, db } = makeEnv({});
    expect((await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx)).status).toBe(200);
    const keys = (db.sqlite.prepare("SELECT key FROM app_settings WHERE key LIKE 'secret.%' ORDER BY key").all() as { key: string }[]).map((r) => r.key);
    expect(keys).toEqual(["secret.ipHash", "secret.session"]);
    // A second isolate on the same database finds the same secrets and migrations.
    const second = { ...(env as unknown as Record<string, unknown>) } as unknown as Env;
    const before = db.sqlite.prepare("SELECT value_json FROM app_settings WHERE key = 'secret.session'").get();
    expect((await host.fetch(new Request("https://euno.test/api/health"), second, makeCtx().ctx)).status).toBe(200);
    expect(db.sqlite.prepare("SELECT value_json FROM app_settings WHERE key = 'secret.session'").get()).toEqual(before);
  });

  it("a session signed with the generated secret works across isolates; a set secret is not stored", async () => {
    const { env, db } = makeEnv({});
    await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx);
    seedAdmin(db);
    const stored = JSON.parse((db.sqlite.prepare("SELECT value_json FROM app_settings WHERE key = 'secret.session'").get() as { value_json: string }).value_json) as string;
    const provider = new WebCryptoAuthProvider({ session: { cookieName: "euno_session", sessionSecret: stored, ttlSeconds: 60, secure: true, sameSite: "Lax", path: "/" } });
    const cookie = (await provider.issueSessionCookie({ userId: "a", role: "admin", channels: { kind: "all" } })).split(";")[0] ?? "";
    const second = { ...(env as unknown as Record<string, unknown>) } as unknown as Env;
    const res = await host.fetch(new Request("https://euno.test/api/admin/ping", { headers: { cookie } }), second, makeCtx().ctx);
    expect(res.status).toBe(200);
    const withEnv = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET });
    await host.fetch(new Request("https://euno.test/api/health"), withEnv.env, makeCtx().ctx);
    expect(withEnv.db.sqlite.prepare("SELECT key FROM app_settings WHERE key = 'secret.session'").all()).toEqual([]);
  });

  it("copies an older install's R2 values to the Storage page once, and starts with only some of them", async () => {
    async function open(vars: Record<string, string>) {
      const fake = makeEnv({ SESSION_SECRET: STRONG_SESSION_SECRET, ...vars });
      await host.fetch(new Request("https://euno.test/api/health"), fake.env, makeCtx().ctx);
      seedAdmin(fake.db);
      const provider = new WebCryptoAuthProvider({ session: { cookieName: "euno_session", sessionSecret: STRONG_SESSION_SECRET, ttlSeconds: 60, secure: true, sameSite: "Lax", path: "/" } });
      const cookie = (await provider.issueSessionCookie({ userId: "a", role: "admin", channels: { kind: "all" } })).split(";")[0] ?? "";
      const get = (path: string) => host.fetch(new Request(`https://euno.test${path}`, { headers: { cookie } }), fake.env, makeCtx().ctx);
      expect((await get("/api/admin/cleanup")).status).toBe(200);
      const listed: { targets: { id: string; name: string | null }[] } = await (await get("/api/admin/storage")).json();
      return listed.targets;
    }
    const all = { R2_PUBLIC_URL: "https://media.example.com", R2_ACCOUNT_ID: "acc", R2_BUCKET_NAME: "media", R2_ACCESS_KEY_ID: "key", R2_SECRET_ACCESS_KEY: "secret" };
    expect((await open(all)).map((target) => [target.id, target.name])).toEqual([["r2-primary", "Main storage"]]);
    expect(await open({})).toEqual([]);
    expect(await open({ R2_ACCOUNT_ID: "x" })).toEqual([]);
  });

  it("answers 503 on /api/ and still serves pages when the database cannot be prepared, then recovers", async () => {
    const { env, db, assets } = makeEnv({});
    db.failOn = "schema_migrations";
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const api = await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx);
      expect(api.status).toBe(503);
      expect(await api.text()).not.toMatch(/schema|sql|migrat/i);
      expect(await (await host.fetch(new Request("https://euno.test/listen"), env, makeCtx().ctx)).text()).toBe("asset");
      expect(assets).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    db.failOn = null;
    expect((await host.fetch(new Request("https://euno.test/api/health"), env, makeCtx().ctx)).status).toBe(200);
  });

  it("only passes plain-text settings through: a binding that shares a setting's name is ignored", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { env, db } = makeEnv({ SESSION_SECRET: {} as unknown as string });
      const res = await host.fetch(new Request("https://euno.test/api/admin/ping"), env, makeCtx().ctx);
      expect(res.status).toBe(401);
      // The object was ignored as "not set", so the app made its own secret.
      expect(db.sqlite.prepare("SELECT key FROM app_settings WHERE key = 'secret.session'").all()).toHaveLength(1);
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
