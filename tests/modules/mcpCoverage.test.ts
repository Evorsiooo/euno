import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOLS } from "../../modules/mcp/server/protocol";
import { NOT_OFFERED } from "../../modules/mcp/server/notOffered";
import { SERVER_MODULES } from "../../modules/server";
import { makePrincipal } from "../../platform/contracts";
import { closedToModules } from "../../worker/moduleApi";
import { createModuleRoutes } from "../../worker/modules";
import { createApiRoutes } from "../../worker/routes";
import { makeServices } from "../worker/support/services";

/**
 * Keeps AI control complete: every route of the app is covered by a tool or listed in `notOffered.ts` with why.
 * A new feature fails here until it has one or the other (AGENTS.md, "AI control covers every feature").
 */

// The modules that come with Euno. A station's own copy may add others, which this does not hold to the rule.
const SHIPPED = ["adaptive-autodj", "analytics", "call-ins", "chat", "compliance", "design-desktop", "design-listings", "design-night", "design-stage", "importers", "lyrics", "mcp", "reactions", "reports", "requests", "webhooks"];

type Bindings = Record<string, never>;
const shipped = SERVER_MODULES.filter((module) => SHIPPED.includes(module.manifest.id));
const routes = [...createApiRoutes<Bindings>(), ...createModuleRoutes<Bindings>(makeServices(), shipped, () => Promise.resolve("anon:test"))];
const names = routes.map((route) => `${route.method} ${route.path}`);

const matches = (pattern: string, name: string): boolean => (pattern.endsWith("*") ? name.startsWith(pattern.slice(0, -1)) : name === pattern);
const offered = TOOLS.flatMap((tool) => tool.routes);
const excluded = Object.values(NOT_OFFERED).flat();
const account = (role: "admin" | "dj") => makePrincipal({ userId: `user-${role}`, role, channels: { kind: "all" }, issuedAtUtcMs: 1, expiresAtUtcMs: 2 ** 50 });

describe("AI control covers every feature", () => {
  it("has a tool, or a stated reason, for every route", () => {
    expect(names.filter((name) => ![...offered, ...excluded].some((pattern) => matches(pattern, name)))).toEqual([]);
  });

  it("names no route that is gone, and none both offered and left out", () => {
    expect([...offered, ...excluded].filter((pattern) => !names.some((name) => matches(pattern, name)))).toEqual([]);
    expect(offered.filter((name) => excluded.some((pattern) => matches(pattern, name)))).toEqual([]);
  });

  it("has what it leaves out for protection closed to modules too", () => {
    const changing = Object.entries(NOT_OFFERED).flatMap(([reason, entries]) => (reason.startsWith("Protects") ? entries : [])).filter((entry) => !entry.startsWith("GET "));
    expect(changing.filter((entry) => !closedToModules(...(entry.split(" ") as [string, string])))).toEqual([]);
    for (const group of ["security", "accounts", "rateLimits", "server", "http", "audit", "module-mcp", "modules", "storage", "trash", "backups", "updates"]) {
      expect(closedToModules("PUT", `/api/admin/settings/${group}`), group).toBe(true);
    }
  });

  it("offers nothing that is closed to modules", () => {
    const closed = offered.filter((entry) => !entry.includes("*") && closedToModules(entry.split(" ")[0]!, entry.split(" ")[1]!));
    expect(closed).toEqual([]);
  });

  it("offers a DJ a one-route tool only when the route lets a DJ in", async () => {
    const wrong: string[] = [];
    for (const tool of TOOLS) {
      const route = tool.routes.length === 1 ? routes.find((each) => `${each.method} ${each.path}` === tool.routes[0]) : undefined;
      if (route === undefined || route.auth.mode !== "required") continue;
      for (const role of ["dj", "admin"] as const) {
        const principal = account(role);
        const seen = [tool.scope].flat().some((scope) => principal.permissions.includes(scope));
        const admitted = await route.admits(principal, "default");
        // Admins see every tool; a route that admits a DJ only for some input (a profile picture) has several scopes.
        if (seen && !admitted && [tool.scope].flat().length === 1) wrong.push(`${role} ${tool.name}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("gives every tool its own name", () => {
    expect(new Set(TOOLS.map((tool) => tool.name)).size).toBe(TOOLS.length);
  });

  it.skipIf(![undefined, "Evorsiooo/euno"].includes(process.env["GITHUB_REPOSITORY"]))("knows every module that comes with Euno", () => {
    const folders = readdirSync("modules", { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "_template");
    expect(folders.map((entry) => entry.name).sort()).toEqual(SHIPPED);
  });
});
