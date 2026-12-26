import { Hono } from "hono";
import { z } from "zod";
import { defineRoute, registerRoutes, type RegisteredRoute } from "../../worker/http/defineRoute";
import { TEST_HTTP_POLICY } from "../worker/support/httpPolicy";
import { describe, expect, it } from "vitest";
import { switchModule } from "../../app/features/modules-page/model/switching";
import { stationFromAnswer } from "../../app/entities/station/station";
import { templateModuleManifest } from "../../modules/_template/manifest";
import { templateServerModule } from "../../modules/_template/server";
import { templateSettings } from "../../modules/_template/server/settings";
import { templateClientModule } from "../../modules/_template/ui";
import { activeModules, checkModules, slotItems } from "../../modules/registry";
import { SERVER_MODULES } from "../../modules/server";
import type { ServerModule } from "../../modules/serverTypes";
import type { ModuleManifest } from "../../modules/types";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { createModuleRoutes, listeningGated, moduleMigrations } from "../../worker/modules";
import { makeServices } from "../worker/support/services";

const ORIGIN = "https://euno.test";
const sender = () => Promise.resolve("anon:test");
const SESSION = "euno-session-secret-0123456789abcdef";

const listed = (id: string, requires: readonly string[] = [], over: Partial<ModuleManifest> = {}) => ({
  manifest: { ...templateModuleManifest, id, requires, apiPrefix: `/api/modules/${id}` as const, uiSlots: [], ...over },
});

describe("a module's own ways of listening", () => {
  it("are gated like the app's, and only when they are the module's own", async () => {
    const services = makeServices();
    await services.settings.save("modules", { enabled: ["gate"] });
    const gate: ServerModule = { manifest: listed("gate", [], { needs: ["listeners.refuse"] }).manifest, listeningPaths: ["/api/modules/gate/join", "/api/health"], mayListen: () => Promise.resolve(false) };
    const route = (path: `/api/${string}`): RegisteredRoute<Record<string, never>> =>
      defineRoute({ method: "GET", path, auth: { mode: "public" }, authorize: () => true, rateLimit: { mode: "cacheable-read", cacheControl: "no-store" }, inputSchema: z.object({}), handler: () => Promise.resolve(Response.json({ ok: true })) });
    const gated = listeningGated<Record<string, never>>(services, [gate], [route("/api/modules/gate/join"), route("/api/health")]);
    const app = new Hono<{ Bindings: Record<string, never> }>();
    registerRoutes(app, gated, { authenticate: async () => ({ authenticated: false, principal: null }), checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: 0 }), recheckPrincipal: async (p) => p, resolveHttpPolicy: TEST_HTTP_POLICY, deriveActorKey: async () => "anon:test" });
    expect((await app.request(`${ORIGIN}/api/modules/gate/join`)).status).toBe(403);
    expect((await app.request(`${ORIGIN}/api/health`)).status).toBe(200);
  });
});

describe("module lists", () => {
  it("refuses a bad id, a repeat, a wrong prefix and a need that is not listed first", () => {
    expect(() => checkModules([listed("Bad_Id")])).toThrow(/Bad module id/);
    expect(() => checkModules([listed("a"), listed("a")])).toThrow(/Duplicate/);
    expect(() => checkModules([listed("a", [], { apiPrefix: "/api/modules/b" })])).toThrow(/prefix/);
    expect(() => checkModules([listed("a", ["b"]), listed("b")])).toThrow(/needs b/);
  });

  it("is on only when switched on together with everything it needs", () => {
    const modules = checkModules([listed("a"), listed("b", ["a"]), listed("c", ["b"])]);
    const on = (ids: readonly string[]) => activeModules(modules, ids).map((m) => m.manifest.id);
    expect(on([])).toEqual([]);
    expect(on(["b", "c"])).toEqual([]);
    expect(on(["c", "b", "a", "gone"])).toEqual(["a", "b", "c"]);
  });

  it("orders what fills a slot", () => {
    const slot = (order: number) => [{ slotId: "studio.panel" as const, componentId: "x", title: "X", order }];
    const items = slotItems([listed("late", [], { uiSlots: slot(2) }), listed("early", [], { uiSlots: slot(1) })], "studio.panel");
    expect(items.map((i) => i.moduleId)).toEqual(["early", "late"]);
  });

  it("has a component for every slot of every module, the template included", async () => {
    for (const slot of templateClientModule.manifest.uiSlots) {
      expect(await templateClientModule.components[slot.componentId]?.()).toBeTypeOf("function");
    }
  });

  it("switches what is needed on, and what needs it off", () => {
    const list = [
      { id: "a", name: "A", description: "", requires: [] },
      { id: "b", name: "B", description: "", requires: ["a"] },
      { id: "c", name: "C", description: "", requires: ["b"] },
    ];
    expect(switchModule(list, [], "c", true)).toEqual(["a", "b", "c"]);
    expect(switchModule(list, ["a", "b", "c"], "a", false)).toEqual([]);
    expect(switchModule(list, ["a", "b", "c"], "c", false)).toEqual(["a", "b"]);
  });

  it("reads the switched-on ids from the public settings, and nothing from an odd answer", () => {
    expect(stationFromAnswer({ settings: { modules: { enabled: ["a", 3] } } }).modules).toEqual(["a"]);
    expect(stationFromAnswer({ settings: { modules: { enabled: "a" } } }).modules).toEqual([]);
  });
});

async function station(modules: readonly ServerModule[] = [templateServerModule]) {
  const services = makeServices();
  const db = services.usage.database;
  await applyMigrations(db, moduleMigrations(modules));
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION }), modules);
  const send = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);
  const note = (text: string) =>
    send("/api/modules/template/notes", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ text }) });
  const switchOn = (enabled: readonly string[]) => services.settings.save("modules", { enabled });
  const count = async () => (await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM template_notes")).rows[0]?.n;
  return { services, db, send, note, switchOn, count };
}

describe("a module on the server", () => {
  it("answers Not found while off, works while on, and stops again when switched off", async () => {
    const t = await station();
    expect((await t.note("hello")).status).toBe(404);
    await t.switchOn(["template"]);
    expect((await t.note("hello")).status).toBe(200);
    await t.switchOn([]);
    expect((await t.note("hello")).status).toBe(404);
    expect(await t.count()).toBe(1);
  });

  it("uses its own saved settings, the request limit included", async () => {
    const t = await station();
    await t.switchOn(["template"]);
    await t.services.settings.write(templateSettings, { maxLength: 3, send: { maxRequests: 5, windowSeconds: 3600 } });
    expect((await t.note("four")).status).toBe(400);
    for (let i = 0; i < 4; i += 1) expect((await t.note("ok")).status).toBe(200);
    expect((await t.note("ok")).status).toBe(429);
    expect(await t.count()).toBe(4);
  });

  it("keeps its settings routes for admins, on or off", async () => {
    const t = await station();
    const routes = createModuleRoutes(t.services, [templateServerModule], sender).filter((route) => route.auth.mode === "required");
    expect(routes.map((route) => route.method).sort()).toEqual(["GET", "PUT"]);
    for (const route of routes) {
      expect(await route.admits(null, "default")).toBe(false);
      expect((await t.send(route.path, { method: route.method, headers: { origin: ORIGIN } })).status).toBe(401);
    }
  });

  it("refuses a route outside its prefix, a stray migration tag and a badly named settings group", () => {
    const services = makeServices();
    const stray: ServerModule = { ...templateServerModule, manifest: { ...templateModuleManifest, id: "other", apiPrefix: "/api/modules/other" } };
    expect(() => createModuleRoutes(services, [stray], sender)).toThrow(/settings module-other/);
    expect(() => createModuleRoutes(services, [{ ...stray, settings: undefined }], sender)).toThrow(/outside/);
    expect(() => moduleMigrations([stray])).toThrow(/tagged/);
  });

  it("builds with every module that ships, and each has a browser part", async () => {
    const { CLIENT_MODULES } = await import("../../modules/client");
    expect(CLIENT_MODULES.map((m) => m.manifest)).toEqual(SERVER_MODULES.map((m) => m.manifest));
    expect(() => createModuleRoutes(makeServices(), SERVER_MODULES, sender)).not.toThrow();
  });
});

describe("who sent a request", () => {
  it("gives a module a hashed key that is the same for one address and never the address", async () => {
    let address = "203.0.113.7";
    const keys: string[] = [];
    const spy: ServerModule = {
      ...templateServerModule,
      routes: <TBindings,>(context: Parameters<NonNullable<ServerModule["routes"]>>[0]) => [
        defineRoute<TBindings, "POST", { mode: "public" }, object>({
          method: "POST",
          path: "/api/modules/template/who",
          auth: { mode: "public" },
          authorize: () => true,
          rateLimit: { mode: "coordinator", scope: "test:who", maxRequests: 100, windowSeconds: 60 },
          inputSchema: z.object({}),
          handler: async ({ request }) => {
            keys.push(await context.senderKey(request));
            return Response.json({ ok: true });
          },
        }),
      ],
    };
    const services = makeServices({ clientAddress: () => address });
    await applyMigrations(services.usage.database, moduleMigrations([spy]));
    await services.settings.save("modules", { enabled: ["template"] });
    const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION }), [spy]);
    const ask = () => app.request(`${ORIGIN}/api/modules/template/who`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: "{}" });
    await ask();
    await ask();
    address = "203.0.113.8";
    await ask();
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys.join()).not.toContain("203.0.113");
  });
});
