import { z } from "zod";
import { hasPermission, normalizeUsername, type AccountOperations, type ChannelScope, type UserRole } from "../../platform/contracts";
import type { ImageRouteServices } from "./images";
import { routeRateLimit } from "./rateLimitSeed";
import { SERVER_GROUP, publicCacheControl } from "../../platform/settings";
import type { SettingsRouteServices } from "./settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

/** What the account routes need from the running app. Null from the resolver means "not set up": the routes answer 503. */
export interface AccountRuntime {
  /** The outside provider's button text, or null when there is none. */
  readonly externalLabel: string | null;
  readonly service: AccountOperations;
  readonly issueSessionCookie: (input: {
    readonly userId: string;
    readonly role: UserRole;
    readonly channels: ChannelScope;
  }) => Promise<string>;
  readonly clearSessionCookie: () => string;
}

export interface AccountRouteServices<TBindings> {
  /** Gives the signed-in person's profile picture; without it none is shown. */
  readonly resolveImages?: ImageRouteServices<TBindings>["resolveImages"];
  readonly resolveAccounts?: (bindings: TBindings) => AccountRuntime | null;
}

/** Every answer here can carry a secret (a cookie or a recovery code), so none may be cached. */
function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

const unavailable = (): Response => noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));

const signInSchema = z.object({ username: z.string(), password: z.string() }).strict();
const setupSchema = z.object({ setupCode: z.string(), username: z.string(), password: z.string() }).strict();
const redeemSchema = z.object({ code: z.string(), password: z.string() }).strict();
const issueSchema = z.object({ username: z.string() }).strict();
const nothingSchema = z.object({}).strict();
const changeNameSchema = z.object({ username: z.string().min(1).max(256), currentPassword: z.string() }).strict();
const changePasswordSchema = z.object({ currentPassword: z.string(), newPassword: z.string() }).strict();

type Resolve<TBindings> = (bindings: TBindings) => AccountRuntime | null;

function signInRoutes<TBindings>(resolve: Resolve<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "POST",
      path: "/api/auth/sign-in",
      botCheck: true,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.signIn"),
      inputSchema: signInSchema,
      handler: async ({ bindings, input }) => {
        const accounts = resolve(bindings);
        if (accounts === null) {
          return unavailable();
        }
        const result = await accounts.service.signIn(input.username, input.password);
        if (!result.ok) {
          return noStore(jsonError(401, "SIGN_IN_FAILED", "Sign-in failed."));
        }
        const { user } = result;
        const cookie = await accounts.issueSessionCookie({ userId: user.id, role: user.role, channels: user.channels });
        const response = noStore(Response.json({ ok: true, user: { username: user.username, role: user.role } }));
        response.headers.append("set-cookie", cookie);
        return response;
      },
    }),
    defineRoute({
      // Public on purpose: a person with a broken or expired session must still be able to sign out.
      method: "POST",
      path: "/api/auth/sign-out",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.signOut"),
      inputSchema: nothingSchema,
      handler: ({ bindings }) => {
        const accounts = resolve(bindings);
        if (accounts === null) {
          return unavailable();
        }
        const response = noStore(Response.json({ ok: true }));
        response.headers.append("set-cookie", accounts.clearSessionCookie());
        return response;
      },
    }),
  ];
}

/** Who is signed in, and the account rules a form may state up front. */
function sessionRoutes<TBindings>(resolve: Resolve<TBindings>, settings?: SettingsRouteServices<TBindings>, images?: ImageRouteServices<TBindings>["resolveImages"]): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/auth/session",
      auth: { mode: "required" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.session"),
      inputSchema: nothingSchema,
      handler: async ({ bindings, principal }) => {
        const accounts = resolve(bindings);
        if (accounts === null || principal === null) {
          return unavailable();
        }
        const account = await accounts.service.describeAccount(principal.userId);
        // Signed in from another site: there is no local name, only the role, and no picture.
        if (account === null) return noStore(Response.json({ ok: true, user: { username: null, role: principal.role } }));
        const picture = (await images?.(bindings)?.urls("avatar", [principal.userId]))?.get(principal.userId) ?? null;
        return noStore(Response.json({ ok: true, user: { id: principal.userId, username: account.username, role: principal.role, pictureUrl: picture } }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/auth/change-password",
      auth: { mode: "required" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.changePassword"),
      inputSchema: changePasswordSchema,
      audit: () => ({ action: "account.password_changed", target: null }),
      handler: async ({ bindings, principal, input }) => {
        const accounts = resolve(bindings);
        if (accounts === null || principal === null) {
          return unavailable();
        }
        const result = await accounts.service.changePassword(principal.userId, input.currentPassword, input.newPassword);
        if (result === "done") {
          return noStore(Response.json({ ok: true }));
        }
        return result === "invalid_input"
          ? noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"))
          : noStore(jsonError(400, "CHANGE_FAILED", "Change failed."));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/auth/change-name",
      auth: { mode: "required" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.changePassword"),
      inputSchema: changeNameSchema,
      audit: () => ({ action: "account.name_changed", target: null }),
      handler: async ({ bindings, principal, input }) => {
        const accounts = resolve(bindings);
        if (accounts === null || principal === null) {
          return unavailable();
        }
        const result = await accounts.service.changeUsername(principal.userId, input.currentPassword, input.username);
        if (result === "done") return noStore(Response.json({ ok: true }));
        if (result === "username_taken") return noStore(jsonError(409, "USERNAME_TAKEN", "That name is taken."));
        return result === "invalid_input"
          ? noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"))
          : noStore(jsonError(400, "CHANGE_FAILED", "Change failed."));
      },
    }),
    defineRoute({
      method: "GET",
      path: "/api/auth/rules",
      auth: { mode: "public" },
      authorize: () => true,
      // The seed cache time; the admin's saved `server` value replaces it in the handler (as on /api/health).
      rateLimit: { mode: "cacheable-read", cacheControl: publicCacheControl(SERVER_GROUP.defaults) },
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const accounts = resolve(bindings);
        if (accounts === null) {
          return unavailable();
        }
        const server = await settings?.resolveSettings?.(bindings)?.get("server");
        return Response.json(
          { ok: true, rules: await accounts.service.rules(), external: accounts.externalLabel === null ? null : { label: accounts.externalLabel } },
          server === undefined ? undefined : { headers: { "cache-control": publicCacheControl(server) } },
        );
      },
    }),
  ];
}

function setupRoute<TBindings>(resolve: Resolve<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: "/api/auth/setup",
    botCheck: true,
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: routeRateLimit("auth.setup"),
    inputSchema: setupSchema,
    handler: async ({ bindings, input }) => {
      const accounts = resolve(bindings);
      if (accounts === null) {
        return unavailable();
      }
      const result = await accounts.service.setupFirstAdmin(input.setupCode, input.username, input.password);
      if (!result.ok) {
        return result.reason === "invalid_input"
          ? noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"))
          : noStore(jsonError(400, "SETUP_FAILED", "Setup failed."));
      }
      const { user } = result;
      const cookie = await accounts.issueSessionCookie({ userId: user.id, role: user.role, channels: user.channels });
      const response = noStore(Response.json({ ok: true, user: { username: user.username, role: user.role } }));
      response.headers.append("set-cookie", cookie);
      return response;
    },
  });
}

function resetRoutes<TBindings>(resolve: Resolve<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "POST",
      path: "/api/auth/reset",
      botCheck: true,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: routeRateLimit("auth.resetRedeem"),
      inputSchema: redeemSchema,
      handler: async ({ bindings, input }) => {
        const accounts = resolve(bindings);
        if (accounts === null) {
          return unavailable();
        }
        const result = await accounts.service.redeemResetCode(input.code, input.password);
        if (result === "invalid_input") {
          return noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"));
        }
        return result === "done"
          ? noStore(Response.json({ ok: true }))
          : noStore(jsonError(400, "RESET_FAILED", "Reset failed."));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/accounts/reset-code",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.accounts.resetCode"),
      inputSchema: issueSchema,
      audit: ({ input }) => ({ action: "account.reset_code_issued", target: normalizeUsername(input.username) }),
      handler: async ({ bindings, input }) => {
        const accounts = resolve(bindings);
        if (accounts === null) {
          return unavailable();
        }
        const issued = await accounts.service.issueResetCode(input.username);
        return issued.ok
          ? noStore(Response.json({ ok: true, code: issued.code, expiresAtUtcMs: issued.expiresAtUtcMs }))
          : noStore(jsonError(404, "NOT_FOUND", "Not found"));
      },
    }),
  ];
}

/**
 * Sign-in, sign-out, first-admin setup and recovery codes (ADR 0004). Failures are vague on
 * purpose: the same answer for an unknown user and a wrong password, and for every setup refusal.
 */
export function createAccountRoutes<TBindings>(services?: AccountRouteServices<TBindings> & SettingsRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const resolve: Resolve<TBindings> = (bindings) => services?.resolveAccounts?.(bindings) ?? null;
  return [...signInRoutes(resolve), setupRoute(resolve), ...resetRoutes(resolve), ...sessionRoutes(resolve, services, services?.resolveImages)];
}
