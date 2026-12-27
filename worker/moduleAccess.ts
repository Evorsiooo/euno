import type { ModuleContext, ServerModule } from "../modules/serverTypes";
import type { ModuleManifest, ModuleNeed } from "../modules/types";
import type { Database } from "../platform/contracts";
import { BUNDLED_MIGRATIONS } from "../platform/db/bundledMigrations";
import type { Migration } from "../platform/db/migrator";
import { SETTINGS_GROUPS, type SettingsGroup } from "../platform/settings";
import { createdTables, refusedSql, type SqlRules } from "./moduleSql";

/**
 * Cuts what the app hands a module down to what its manifest asks for (ADR 0005, decision 4). Module code still runs
 * inside the app, so this limits what the app gives it, not what the language lets it reach (modules/README.md).
 */

const APP_TABLES = [...BUNDLED_MIGRATIONS.flatMap((migration) => createdTables(migration.sql)), "schema_migrations"];

export const tablePrefix = (id: string): string => `${id.replaceAll("-", "_")}_`;

function sqlRules(manifest: ModuleManifest, modules: readonly ServerModule[]): SqlRules {
  const others = modules.filter((module) => module.manifest.id !== manifest.id).flatMap((module) => (module.migrations ?? []).flatMap((m) => createdTables(m.sql)));
  return { prefix: tablePrefix(manifest.id), protected: new Set([...APP_TABLES, ...others]), mayReadShared: manifest.needs.includes("library.read") };
}

/** The module's own migrations, refused as a whole when one reaches past its own tables. */
export function checkedMigrations(module: ServerModule, modules: readonly ServerModule[]): readonly Migration[] {
  const { manifest, migrations = [] } = module;
  const rules = { ...sqlRules(manifest, modules), migration: true };
  for (const migration of migrations) {
    if (!migration.tag.startsWith(`${manifest.id}/`)) throw new Error(`Module ${manifest.id} has a migration tagged ${migration.tag}`);
    for (const statement of migration.sql.split("--> statement-breakpoint")) {
      const why = refusedSql(statement, rules);
      if (why !== null) throw new Error(`Module ${manifest.id}, migration ${migration.tag}: ${why}`);
    }
  }
  return migrations;
}

/** Module statements are mostly fixed text, so each is read once. */
const REMEMBERED = 500;

function ownTablesOnly(database: Database, manifest: ModuleManifest, rules: SqlRules): Database {
  const passed = new Set<string>();
  const check = (sql: string): void => {
    if (passed.has(sql)) return;
    const why = refusedSql(sql, rules);
    if (why !== null) throw new Error(`Module ${manifest.id} was refused a statement: ${why}`);
    if (passed.size < REMEMBERED) passed.add(sql);
  };
  return Object.freeze<Database>({
    maxBatchSize: database.maxBatchSize,
    // The text is made a string first, so what was checked is what runs.
    query: async (sql, params) => {
      const text = String(sql);
      check(text);
      return database.query(text, params);
    },
    execute: async (sql, params) => {
      const text = String(sql);
      check(text);
      return database.execute(text, params);
    },
    batch: async (statements) => {
      // Copied first, so what was checked is what runs.
      const copies = statements.map((statement) => ({ ...statement, sql: String(statement.sql) }));
      for (const { sql } of copies) check(sql);
      return database.batch(copies);
    },
  });
}

/** The module may connect to the hosts its manifest lists, over HTTPS; `*` is for addresses an admin types. */
function listedHostsOnly(fetcher: ModuleContext["fetchPublic"], manifest: ModuleManifest): ModuleContext["fetchPublic"] {
  const hosts = new Set(manifest.connects ?? []);
  return async (url, init) => {
    const address = String(url);
    if (hosts.has("*")) return fetcher(address, init);
    const parsed = new URL(address);
    if (parsed.protocol !== "https:" || !hosts.has(parsed.hostname)) throw new Error(`Module ${manifest.id} may not connect to ${parsed.hostname}`);
    // A redirect could lead anywhere, so it is not followed.
    return fetcher(address, { ...init, redirect: "manual" });
  };
}

type Handle = (...args: never[]) => Promise<unknown>;

/** The same handles, or ones that refuse when the module did not ask for them. */
function only<G extends { [K in keyof G]: Handle }>(allowed: boolean, moduleId: string, need: ModuleNeed, handles: G): G {
  // Always a fresh frozen copy, so no module can swap a handle that another one is using.
  if (allowed) return Object.freeze({ ...handles });
  const refuse = () => Promise.reject(new Error(`Module ${moduleId} does not ask for ${need}`));
  return Object.freeze(Object.fromEntries(Object.keys(handles).map((name) => [name, refuse]))) as unknown as G;
}

/** Its own settings, and the station's name and looks, which every visitor is shown anyway. */
function settingsFor(full: ModuleContext, moduleId: string): Pick<ModuleContext, "readSettings" | "writeSettings"> {
  const own = `module-${moduleId}`;
  return {
    // The key is taken once, so a group cannot answer with one key to the check and another to the read. The app's own
    // station group is read, not the object handed in, so no other shape can be asked for under its key.
    readSettings: async <T>(group: SettingsGroup<T>) => {
      const asked: SettingsGroup<T> = { ...group, key: String(group.key) };
      if (asked.key === SETTINGS_GROUPS.station.key) return (await full.readSettings(SETTINGS_GROUPS.station)) as T;
      if (asked.key !== own) throw new Error(`Module ${moduleId} may only read its own settings`);
      return full.readSettings(asked);
    },
    writeSettings: async (group, value) => {
      const asked = { ...group, key: String(group.key) };
      if (asked.key !== own) throw new Error(`Module ${moduleId} may only save its own settings`);
      await full.writeSettings(asked, value);
    },
  };
}

/**
 * A vault that opens only what this module sealed. The server seals other things with the same secret (storage keys),
 * so each value carries its owner's name. Webhook addresses saved before that carry none: that module alone still
 * opens them, and only when they look like one (an address, or its 48 character signing secret).
 */
function ownSeals(vault: ModuleContext["vault"], moduleId: string): ModuleContext["vault"] {
  const mark = `module:${moduleId}\n`;
  const earlier = (opened: string | null) => (moduleId === "webhooks" && opened !== null && /^(\s*https?:\/\/|[0-9a-f]{48}$)/i.test(opened) ? opened : null);
  return Object.freeze<ModuleContext["vault"]>({
    seal: (value) => vault.seal(mark + value),
    unseal: async (sealed) => {
      const opened = await vault.unseal(sealed);
      return opened?.startsWith(mark) === true ? opened.slice(mark.length) : earlier(opened);
    },
  });
}

/** What one module's code is given. Anything its manifest does not ask for throws, or is absent. */
export function scopedContext(full: ModuleContext, module: ServerModule, modules: readonly ServerModule[]): ModuleContext {
  const { manifest } = module;
  const { id } = manifest;
  const needs = new Set<ModuleNeed>(manifest.needs);
  const read = needs.has("library.read");
  const act = needs.has("people.act");
  const { describeTracks, describeReplay, coverUrls, played, describeUser, passwordStamp } = full;
  const account = only(act, id, "people.act", { passwordStamp });
  return Object.freeze<ModuleContext>({
    database: ownTablesOnly(full.database, manifest, sqlRules(manifest, modules)),
    voice: needs.has("voice") && full.voice !== null ? Object.freeze({ ...full.voice }) : null,
    senderKey: full.senderKey,
    ...only(read, id, "library.read", { describeTracks, describeReplay, coverUrls, played }),
    library: Object.freeze({
      ...only(read, id, "library.read", { tracks: full.library.tracks }),
      ...only(needs.has("library.off_air"), id, "library.off_air", { setBlocked: full.library.setBlocked }),
    }),
    ...only(act || needs.has("people.names"), id, "people.names", { describeUser }),
    ...account,
    app: only(act, id, "people.act", full.app),
    queue: only(needs.has("queue"), id, "queue", full.queue),
    ingest: only(needs.has("library.add"), id, "library.add", { ...full.ingest }),
    vault: ownSeals(full.vault, id),
    fetchPublic: listedHostsOnly(full.fetchPublic, manifest),
    busy: full.busy,
    signals: full.signals,
    activeModules: full.activeModules,
    ...settingsFor(full, id),
  });
}

/** The request as module code sees it: without the cookie that holds somebody's sign-in. The body is already read. */
export function withoutCookie(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  const bare = new Request(request.url, { method: request.method, headers });
  // Cloudflare's facts about the visitor (their country) travel beside the request, not in it.
  const facts = (request as { readonly cf?: unknown }).cf;
  if (facts !== undefined) Object.defineProperty(bare, "cf", { value: facts });
  return bare;
}
