import type { ModuleActor, ModuleApi } from "../modules/serverTypes";
import { makePrincipal, type SessionPrincipal } from "../platform/contracts";
import type { RegisteredRoute, RouteAudit, RouteRuntimeDeps } from "./http/defineRoute";

/**
 * Lets a module use the app's own routes in the name of an account (`ModuleApi`). The request never leaves the
 * process: the route's sign-in re-read, role check, request limit, input check and audit entry all run as usual.
 * The account's rights are cut down to the actor's scopes before the route sees them.
 */

/**
 * What no module may do in anybody's name, AI control included, whatever it asks for: reach backups at all, hand
 * itself or anyone a way in (a new account, a reset code, an upload key, a new AI connection), change a sign-in name
 * or password, install updates or modules, switch modules on and off, change where files are kept or the outside
 * service keys, change who may reach the station and how sign-in is protected (the `security`, `accounts`, `rateLimits`, `server`,
 * `http` and `audit` settings), or delete songs for good. A route added for one of these goes under these paths. Putting a song back
 * from the trash is allowed: it destroys nothing.
 */
const NEVER = /^\/api\/admin\/(backups|accounts\/reset-code|install)/;
const ONLY_READ = /^\/api\/admin\/(trash(?!\/restore$)|storage|connections|settings\/(modules|module-mcp|storage|trash|backups|updates|security|accounts|rateLimits|server|http|audit)$)/;
const NEVER_WRITE = /^(\/api\/auth\/|\/api\/admin\/users$|\/api\/modules\/(importers\/keys$|mcp\/answer$))/;

export const closedToModules = (method: string, path: string): boolean => NEVER.test(path) || (method !== "GET" && (NEVER_WRITE.test(path) || ONLY_READ.test(path)));

/** Stands for the account until the route re-reads it. It carries no rights of its own. */
const placeholder = (userId: string): SessionPrincipal => ({
  ...makePrincipal({ userId, role: "listener", channels: { kind: "channels", channelIds: [] }, issuedAtUtcMs: Date.now(), expiresAtUtcMs: Date.now() + 60_000 }),
  permissions: [],
});

export function createModuleApi<TBindings>(
  routes: () => readonly RegisteredRoute<TBindings>[],
  deps: RouteRuntimeDeps<TBindings>,
  record: ((principal: SessionPrincipal, audit: RouteAudit) => Promise<void>) | null,
  recordPerson: ((principal: SessionPrincipal, audit: RouteAudit) => Promise<void>) | null,
): ModuleApi {
  const account = async ({ userId, scopes }: ModuleActor): Promise<SessionPrincipal | null> => {
    // Somebody signed in from another site has no stored role to re-read, so nothing can be allowed in their name.
    if (userId.startsWith("sso:")) return null;
    const fresh = await deps.recheckPrincipal(placeholder(userId));
    return fresh === null ? null : { ...fresh, permissions: fresh.permissions.filter((permission) => scopes.includes(permission)) };
  };
  return {
    account,
    record: async (actor, entry, by) => {
      const principal = await account(actor);
      if (principal !== null) await (by === "person" ? recordPerson : record)?.(principal, entry);
    },
    call: async (bindings, actor, { method, origin, path, input = {} }) => {
      if (closedToModules(method, path)) return { status: 403, body: null };
      const route = routes().find((candidate) => candidate.method === method && candidate.path === path);
      if (route === undefined) return { status: 404, body: null };
      const url = new URL(path, origin);
      if (method === "GET") {
        for (const [name, value] of Object.entries(input)) if (typeof value === "string" || typeof value === "number") url.searchParams.set(name, `${value}`);
      }
      const request = new Request(url, method === "GET" ? {} : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
      // No bot check (nobody is at a browser), no shared cache, and the audit entry says AI.
      const response = await route.dispatch(bindings as TBindings, request, {
        checkRateLimit: deps.checkRateLimit,
        deriveActorKey: deps.deriveActorKey,
        resolveHttpPolicy: deps.resolveHttpPolicy,
        ...(deps.resolveRateLimit === undefined ? {} : { resolveRateLimit: deps.resolveRateLimit }),
        authenticate: () => Promise.resolve({ authenticated: true, principal: placeholder(actor.userId) }),
        recheckPrincipal: () => account(actor),
        ...(record === null ? {} : { recordAudit: record }),
      });
      await deps.afterRoute?.({ path: route.path, status: response.status });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
  };
}
