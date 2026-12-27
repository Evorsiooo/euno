import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { describe, expect, it } from "vitest";
import { templateServerModule } from "../../modules/_template/server";
import { templateModuleManifest } from "../../modules/_template/manifest";
import { SERVER_MODULES } from "../../modules/server";
import type { ModuleContext, ServerModule } from "../../modules/serverTypes";
import type { ModuleManifest } from "../../modules/types";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { defineRoute } from "../../worker/http/defineRoute";
import { scopedContext } from "../../worker/moduleAccess";
import { closedToModules } from "../../worker/moduleApi";
import { createModuleRoutes, moduleContext, moduleMigrations, vaultOf } from "../../worker/modules";
import { refusedSql, type SqlRules } from "../../worker/moduleSql";
import { makeServices } from "../worker/support/services";

const rules: SqlRules = { prefix: "likes_", protected: new Set(["users", "tracks", "settings", "other_things"]), mayReadShared: false };

describe("what a module's SQL may reach", () => {
  it.each([
    "SELECT v FROM likes_votes WHERE id = ?",
    "INSERT INTO likes_votes (v) VALUES (?) ON CONFLICT(v) DO UPDATE SET v = excluded.v",
    "DELETE FROM likes_votes WHERE v < ?;",
    "WITH old AS (SELECT v FROM likes_votes) UPDATE OR IGNORE likes_votes SET v = 1",
  ])("allows its own tables: %s", (sql) => expect(refusedSql(sql, rules)).toBeNull());

  it.each([
    "SELECT password_hash FROM users",
    "SELECT * FROM \"Users\"",
    "SELECT * FROM main.[users]",
    "SELECT * FROM 'users'",
    "SELECT * FROM likes_votes, other_things",
    "SELECT 1 WHERE ? IN users",
    "SELECT * FROM/**/users--",
    "SELECT sql FROM sqlite_master",
    "SELECT * FROM pragma_table_info('likes_votes')",
    "DELETE FROM tracks",
    "UPDATE settings SET value = ?",
    "INSERT INTO somewhere_else VALUES (1)",
    "SELECT 1; DELETE FROM likes_votes",
    "PRAGMA writable_schema = 1",
    "ATTACH DATABASE 'x' AS y",
    "CREATE TABLE likes_more (id)",
    // SQLite reads `$a(')` as one parameter, which would hide the rest from a reader that sees a quote.
    "SELECT $a('), password_hash FROM users --'",
    "WITH x AS (SELECT $a(')) DELETE FROM users --') DELETE FROM likes_votes",
    "SELECT :a, password_hash FROM users",
    "SELECT @a('), 1 FROM users --'",
    "SELECT #a('), 1 FROM users --'",
    "SELECT 1FROM users",
  ])("refuses: %s", (sql) => expect(refusedSql(sql, rules)).not.toBeNull());

  it("lets a module that asks read the library, and never write it", () => {
    const reader = { ...rules, mayReadShared: true };
    expect(refusedSql("SELECT title FROM tracks", reader)).toBeNull();
    expect(refusedSql("INSERT INTO likes_votes SELECT id FROM tracks", reader)).toBeNull();
    expect(refusedSql("DELETE FROM tracks", reader)).not.toBeNull();
    expect(refusedSql("SELECT * FROM users", reader)).not.toBeNull();
  });

  it("holds migrations to the module's own tables", () => {
    const migration = { ...rules, migration: true };
    expect(refusedSql("CREATE TABLE likes_more (id TEXT)", migration)).toBeNull();
    expect(refusedSql("CREATE INDEX likes_i ON likes_more (id)", migration)).toBeNull();
    for (const sql of ["DROP TABLE users", "ALTER TABLE likes_more RENAME TO mine", "CREATE TRIGGER likes_t AFTER INSERT ON likes_more BEGIN SELECT 1; END", "CREATE VIEW likes_v AS SELECT 1", "CREATE INDEX likes_i ON users (id)", "CREATE TABLE likes_x (u REFERENCES users)"]) {
      expect(refusedSql(sql, migration), sql).not.toBeNull();
    }
  });
});

const asking = (over: Partial<ModuleManifest>): ServerModule => ({ manifest: { ...templateModuleManifest, ...over } });

describe("what a module is handed", () => {
  const hand = (over: Partial<ModuleManifest> = {}) => scopedContext(moduleContext(makeServices(), []), asking(over), []);

  it("is nothing it did not ask for", async () => {
    const context = hand();
    expect(context.voice).toBeNull();
    expect(context).not.toHaveProperty("storage");
    expect(context).not.toHaveProperty("coordinator");
    await expect(context.describeTracks(["a"])).rejects.toThrow(/library.read/);
    await expect(context.library.setBlocked("a", true)).rejects.toThrow(/library.off_air/);
    await expect(context.queue.append("default", "a")).rejects.toThrow(/queue/);
    await expect(context.ingest.addTracks("p", [])).rejects.toThrow(/library.add/);
    await expect(context.app.call({}, { userId: "admin", scopes: [] }, { method: "GET", origin: "https://euno.test", path: "/api/admin/users" })).rejects.toThrow(/people.act/);
    await expect(context.describeUser("admin")).rejects.toThrow(/people.names/);
    await expect(context.database.query("SELECT * FROM users")).rejects.toThrow(/refused/);
    await expect(context.fetchPublic("https://example.com/", {})).rejects.toThrow(/may not connect/);
  });

  it("cannot widen what it asked for by handing in a shifting settings group, or swap a shared handle", async () => {
    let asked = 0;
    const shifting = { ...SETTINGS_GROUPS.modules, get key() { return asked++ === 0 ? "module-template" : "modules"; } };
    const context = hand({ needs: ["queue"] });
    await context.writeSettings(shifting as never, { enabled: ["mcp"] } as never).catch(() => undefined);
    await expect(context.readSettings(SETTINGS_GROUPS.modules)).rejects.toThrow(/own settings/);
    expect(Object.isFrozen(context.vault)).toBe(true);
    expect(Object.isFrozen(context.queue)).toBe(true);
  });

  it("opens only what it sealed itself", async () => {
    const full = moduleContext(makeServices(), [], undefined, { vault: vaultOf("euno-session-secret-0123456789abcdef") });
    const context = scopedContext(full, asking({}), []);
    expect(await context.vault.unseal(await context.vault.seal("mine"))).toBe("mine");
    expect(await context.vault.unseal(await full.vault.seal("a storage key"))).toBeNull();
    expect(await scopedContext(full, asking({ id: "other" }), []).vault.unseal(await context.vault.seal("mine"))).toBeNull();
  });

  it("still opens a webhook address saved before values carried their module, and no storage key", async () => {
    const full = moduleContext(makeServices(), [], undefined, { vault: vaultOf("euno-session-secret-0123456789abcdef") });
    const { vault } = scopedContext(full, asking({ id: "webhooks" }), []);
    for (const old of ["https://hooks.example/x/token", " HTTPS://hooks.example/x", "a1".repeat(24)]) expect(await vault.unseal(await full.vault.seal(old))).toBe(old);
    expect(await vault.unseal(await full.vault.seal("b2".repeat(32)))).toBeNull();
    expect(await scopedContext(full, asking({}), []).vault.unseal(await full.vault.seal("https://x.test"))).toBeNull();
  });

  it("reads the station's settings and its own, never the switches", async () => {
    const context = hand();
    await expect(context.readSettings(SETTINGS_GROUPS.station)).resolves.toBeDefined();
    await expect(context.readSettings(SETTINGS_GROUPS.modules)).rejects.toThrow(/own settings/);
    await expect(context.writeSettings(SETTINGS_GROUPS.station, SETTINGS_GROUPS.station.defaults)).rejects.toThrow(/own settings/);
  });

  it("reaches only the hosts it lists, over HTTPS", async () => {
    const context = hand({ connects: ["lrclib.net"] });
    await expect(context.fetchPublic("https://elsewhere.net/", {})).rejects.toThrow(/may not connect/);
    await expect(context.fetchPublic("http://lrclib.net/", {})).rejects.toThrow(/may not connect/);
  });

  it("cannot call the routes that restore, delete for good, move storage or switch modules", () => {
    for (const [method, route] of [["GET", "/api/admin/backups"], ["POST", "/api/admin/trash/delete"], ["POST", "/api/admin/storage/remove"], ["PUT", "/api/admin/settings/modules"], ["PUT", "/api/admin/settings/backups"], ["POST", "/api/admin/accounts/reset-code"], ["POST", "/api/admin/users"]] as const) {
      expect(closedToModules(method, route), route).toBe(true);
    }
    expect(closedToModules("GET", "/api/admin/settings/modules")).toBe(false);
    expect(closedToModules("GET", "/api/admin/users")).toBe(false);
  });
});

describe("a module's routes", () => {
  const sessionSecret = "euno-session-secret-0123456789abcdef";

  it("get no host bindings and no sign-in cookie, and can set no cookie", async () => {
    let seen: { bindings: unknown; cookie: string | null } | null = null;
    const nosy: ServerModule = {
      ...templateServerModule,
      routes: () => [
        defineRoute({
          method: "POST",
          path: "/api/modules/template/look",
          auth: { mode: "public" },
          authorize: () => true,
          rateLimit: { mode: "coordinator", scope: "look", maxRequests: 5, windowSeconds: 60 },
          inputSchema: z.object({}),
          handler: ({ bindings, request }) => {
            seen = { bindings, cookie: request.headers.get("cookie") };
            return new Response("{}", { headers: { "set-cookie": "a=b" } });
          },
        }),
      ],
    };
    const services = makeServices();
    await applyMigrations(services.usage.database, moduleMigrations([nosy]));
    await services.settings.save("modules", { enabled: ["template"] });
    const app = createApp(services, parseAppConfig({ SESSION_SECRET: sessionSecret }), [nosy]);
    const answer = await app.request("https://euno.test/api/modules/template/look", { method: "POST", headers: { cookie: "session=secret", origin: "https://euno.test", "content-type": "application/json" }, body: "{}" }, { SECRET: "host secret" });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("set-cookie")).toBeNull();
    expect(seen).toEqual({ bindings: {}, cookie: null });
  });

  it("must be made with defineRoute and left as made", () => {
    const copied: NonNullable<ServerModule["routes"]> = <T>(context: ModuleContext) => (templateServerModule.routes?.<T>(context) ?? []).map((route) => ({ ...route }));
    const swapped: ServerModule = { ...templateServerModule, routes: copied };
    expect(() => createModuleRoutes(makeServices(), [swapped], () => Promise.resolve("x"))).toThrow(/defineRoute/);
  });

  it("run for every module that ships under its own declaration", () => {
    expect(() => moduleMigrations(SERVER_MODULES)).not.toThrow();
  });
});

describe("the build check", () => {
  /** A copy of what the check reads, with one module made to misbehave. */
  function checked(change: (folder: string) => void): string {
    const root = mkdtempSync(path.join(tmpdir(), "euno-check-"));
    for (const part of ["scripts/check-modules.mjs", "worker/moduleSql.ts", "drizzle/migrations", "modules/_template"]) {
      cpSync(part, path.join(root, part), { recursive: true });
    }
    // Found the way code finds a package, not by a path: the mutation run tests a copy with no node_modules of its own.
    const modules = path.dirname(path.dirname(createRequire(import.meta.url).resolve("typescript/package.json")));
    symlinkSync(modules, path.join(root, "node_modules"), "junction");
    mkdirSync(path.join(root, "modules"), { recursive: true });
    change(path.join(root, "modules/_template"));
    try {
      return execFileSync(process.execPath, [path.join(root, "scripts/check-modules.mjs")], { stdio: "pipe" }).toString();
    } catch (error) {
      return String((error as { stderr: Buffer }).stderr);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  const append = (file: string, text: string) => (folder: string) => writeFileSync(path.join(folder, file), `${readFileSync(path.join(folder, file), "utf8")}\n${text}\n`);

  it("passes the template as it is", () => expect(checked(() => {})).toContain("passed"));

  it.each([
    ["server/index.ts", "export const a = process.env.SECRET;", "may not use process"],
    ["server/index.ts", "export const a = () => fetch('https://x.test');", "may not use fetch"],
    ["server/index.ts", "import { env } from 'cloudflare:workers';\nexport const a = env;", "may not import"],
    ["server/index.ts", "import { readFileSync } from 'node:fs';\nexport const a = readFileSync;", "may not import"],
    ["server/index.ts", "export const a = 'SELECT password_hash FROM users';", "its SQL is refused"],
    ["server/index.ts", "export const a = ({}).constructor;", "may not use .constructor"],
    ["ui/index.ts", "export const a = () => document.body.append('x');", "may not use .body"],
    ["ui/index.ts", "export const a = '/api/admin/users';", "appCalls"],
    ["ui/index.ts", "export const a = () => window.fetch('x');", "may not use .fetch"],
    ["ui/index.ts", "export const a = 'fixed inset-0 z-50';", "over the page"],
    ["ui/index.ts", "export const a = () => document.createElement('dialog');", "may not create"],
    ["ui/note-box.tsx", "export const A = () => <div popover='manual' />;", "may not use popover"],
    ["server/index.ts", "export const a = 'PRAGMA foreign_keys=OFF';", "its SQL is refused"],
    ["server/index.ts", "export const a = 'CREATE VIRTUAL TABLE template_s USING fts5(x)';", "its SQL is refused"],
    ["server/index.ts", "export const a = 'INSERT INTO tracks (id) VALUES (1)';", "may not reach the table tracks"],
    ["server/index.ts", "export const a = { mayListen: () => Promise.resolve(false) };", "listeners.refuse"],
    ["server/index.ts", "import { a as b } from '../ui/index';\nexport const a = b;", "cannot use ui/"],
  ])("refuses in %s: %s", (file, text, message) => expect(checked(append(file, text))).toContain(message));

  /** The template made into a design with this style sheet. */
  const design = (css: string) => (folder: string) => {
    const manifest = path.join(folder, "manifest.ts");
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace("uiSlots: [", 'uiSlots: [{ slotId: "public.design", componentId: "page", title: "Page", order: 1 },'));
    writeFileSync(path.join(folder, "ui/design.css"), css);
  };

  it("lets a design bring a style sheet of its own page", () => {
    const css = '@import "@fontsource/ibm-plex-mono/400.css";\n:root:has(.template) { --radius-surface: 0; }\n@media (width >= 48rem) { .template h2, .template li:hover > span { color: inherit; } }\n@keyframes template-spin { to { opacity: 1; } }';
    expect(checked(design(css))).toContain("passed");
  });

  it.each([
    ["body { display: none; }", "must start with .template"],
    [".template, .shell { display: none; }", "must start with .template"],
    [".templates h2 { color: inherit; }", "must start with .template"],
    ["@media (width >= 1px) { button { display: none; } }", "must start with .template"],
    [".template a { position: fixed; }", "over the page"],
    [".template { background: url(https://x.test/a.png); }", "may not fetch"],
    ['.template { background: image-set("https://x.test/a.png" 1x); }', "may not fetch"],
    ['@import "https://x.test/a.css";', "may only import a bundled font"],
    ['@IMPORT "https://x.test/a.css";', "may only import a bundled font"],
    [".template { color: red; body, button { display: none; } }", "may not nest"],
    [".template ~ * { display: none; }", "must start with .template"],
    [":root:has(.template) body nav { display: none; }", "must start with .template"],
    ['.template a::after { content: "/*"; } body { display: none; } .template b::after { content: "*/"; }', "must start with .template"],
    [".template a { position: var(--p); }", "over the page"],
    [".template a { p\\6F sition: fixed; }", "may not use escapes"],
    ['.template a { content: "x\n; } body { display: none; } .template b { content: y"; }', "inside quotes"],
    ["@keyframes euno-turn { to { opacity: 0; } }", "starting with template-"],
    ['@font-face { font-family: "DM Sans Variable"; }', "may only import a bundled font"],
  ])("refuses in a design's style sheet: %s", (css, message) => expect(checked(design(css))).toContain(message));
});
