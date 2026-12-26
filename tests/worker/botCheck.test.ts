import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineRoute, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { BOT_CHECK_HEADER, type BotCheck } from "../../worker/http/botCheck";
import { parseBotCheck } from "../../worker/botCheckConfig";
import { createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";

const route = (botCheck: boolean) =>
  defineRoute<unknown, "POST", { readonly mode: "public" }, Record<string, never>>({
    method: "POST",
    path: "/api/test",
    ...(botCheck ? { botCheck: true } : {}),
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: { mode: "coordinator", scope: "auth.signIn", maxRequests: 10, windowSeconds: 60 },
    inputSchema: z.object({}),
    handler: () => Response.json({ ok: true }),
  });

function harness(accepts: boolean, on = true) {
  const verifyToken = vi.fn(() => Promise.resolve({ verified: accepts, reason: null }));
  const check: BotCheck = { siteKey: "public-key", guard: { verifyToken } };
  const checkRateLimit = vi.fn(() => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: 0 }));
  const deps = {
    authenticate: () => Promise.resolve({ authenticated: false, principal: null }),
    checkRateLimit,
    deriveActorKey: () => Promise.resolve("anon:abc"),
    resolveHttpPolicy: () => Promise.resolve({ allowedOrigins: [], maxBodyBytes: 1000, preflightMaxAgeSeconds: 60 }),
    recheckPrincipal: (p: unknown) => Promise.resolve(p),
    botCheck: () => Promise.resolve(on ? check : null),
  } as unknown as RouteRuntimeDeps<unknown>;
  return { deps, verifyToken, checkRateLimit };
}

const post = (answer?: string) =>
  new Request("https://station.test/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", ...(answer === undefined ? {} : { [BOT_CHECK_HEADER]: answer }) },
    body: "{}",
  });

describe("bot check on public write routes", () => {
  it("asks for an answer, with the public key, before the request counts against the limit", async () => {
    const { deps, checkRateLimit, verifyToken } = harness(true);
    const response = await route(true).dispatch({}, post(), deps);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, error: { code: "BOT_CHECK", message: "Request failed." }, siteKey: "public-key" });
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it("lets an accepted answer through and refuses a rejected one, after the limit", async () => {
    const good = harness(true);
    expect((await route(true).dispatch({}, post("answer"), good.deps)).status).toBe(200);
    expect(good.verifyToken).toHaveBeenCalledWith("answer", "anon:abc");
    const bad = harness(false);
    expect((await route(true).dispatch({}, post("answer"), bad.deps)).status).toBe(403);
    expect(bad.checkRateLimit).toHaveBeenCalledOnce();
  });

  it("changes nothing when switched off or on a route that does not ask", async () => {
    expect((await route(true).dispatch({}, post(), harness(false, false).deps)).status).toBe(200);
    expect((await route(false).dispatch({}, post(), harness(false).deps)).status).toBe(200);
  });
});

describe("bot check setup", () => {
  it("needs both keys or neither", () => {
    expect(parseBotCheck({})).toBeNull();
    expect(parseBotCheck({ TURNSTILE_SITE_KEY: "a", TURNSTILE_SECRET_KEY: "b" })).toEqual({ siteKey: "a", secretKey: "b" });
    expect(() => parseBotCheck({ TURNSTILE_SITE_KEY: "a" })).toThrow();
  });

  it("is off without keys, and off by default with them", async () => {
    const settings = { get: () => Promise.resolve({ botCheck: false }) };
    const services = { settings, coordinator: {}, clientAddress: () => null, cleanup: null, usage: { database: {} } } as unknown as Parameters<typeof createRuntimeDeps>[0];
    await expect(createRuntimeDeps(services, parseAppConfig({})).botCheck?.()).resolves.toBeNull();
    const keys = { TURNSTILE_SITE_KEY: "a", TURNSTILE_SECRET_KEY: "b" };
    await expect(createRuntimeDeps(services, parseAppConfig(keys)).botCheck?.()).resolves.toBeNull();
    const on = { ...services, settings: { get: () => Promise.resolve({ botCheck: true }) } } as unknown as typeof services;
    await expect(createRuntimeDeps(on, parseAppConfig(keys)).botCheck?.()).resolves.toMatchObject({ siteKey: "a" });
    await expect(createRuntimeDeps(on, parseAppConfig({ ...keys, BOT_CHECK: "off" })).botCheck?.()).resolves.toBeNull();
  });
});
