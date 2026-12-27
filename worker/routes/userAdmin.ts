import { z } from "zod";
import { hasPermission, normalizeUsername, type UserChangeResult } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { AccountRouteServices } from "./accounts";
import { routeRateLimit } from "./rateLimitSeed";

/** The role the admin picks. Anything else is refused by the schema before any code runs. */
const roleSchema = z.enum(["admin", "manager", "dj", "listener"]);
const usernameSchema = z.string().min(1).max(256);

const listSchema = z.object({ role: roleSchema.optional(), after: usernameSchema.optional() });
const createSchema = z.object({ username: z.string(), password: z.string(), role: roleSchema }).strict();
const roleChangeSchema = z.object({ username: usernameSchema, role: roleSchema }).strict();
const deleteSchema = z.object({ username: usernameSchema }).strict();

/** Answers carry account names, so none may be cached. */
function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

/** Every answer for a change to another person's account. The two guards have their own codes so the screen can say why. */
function changeAnswer(result: UserChangeResult): Response {
  switch (result) {
    case "done":
      return noStore(Response.json({ ok: true }));
    case "not_found":
      return noStore(jsonError(404, "NOT_FOUND", "Not found"));
    case "last_admin":
      return noStore(jsonError(409, "LAST_ADMIN", "Change not allowed."));
    case "self":
      return noStore(jsonError(409, "SELF_CHANGE", "Change not allowed."));
  }
}

/**
 * The DJs and users admin routes (ux-spec 5.5): list, create, change role, delete. Reset codes use
 * `POST /api/admin/accounts/reset-code`. Site-wide admins only, like the other account routes.
 */
export function createUserAdminRoutes<TBindings>(services?: AccountRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const accounts = (bindings: TBindings) => services?.resolveAccounts?.(bindings)?.service ?? null;
  const unavailable = () => noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
  const adminOnly = ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "admin:danger");
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/users",
      auth: { mode: "required" },
      authorize: adminOnly,
      rateLimit: routeRateLimit("admin.users.read"),
      inputSchema: listSchema,
      handler: async ({ bindings, principal, input }) => {
        const service = accounts(bindings);
        if (service === null || principal === null) return unavailable();
        const page = await service.listUsers(principal.userId, {
          ...(input.role === undefined ? {} : { role: input.role }),
          ...(input.after === undefined ? {} : { afterUsername: input.after }),
        });
        const pictures = await services?.resolveImages?.(bindings)?.urls("avatar", page.users.map((user) => user.id));
        const users = page.users.map((user) => ({ ...user, pictureUrl: pictures?.get(user.id) ?? null }));
        return noStore(Response.json({ ok: true, users, next: page.next }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/users",
      auth: { mode: "required" },
      authorize: adminOnly,
      rateLimit: routeRateLimit("admin.users.write"),
      inputSchema: createSchema,
      audit: ({ input }) => ({ action: "account.create", target: normalizeUsername(input.username) }),
      handler: async ({ bindings, input }) => {
        const service = accounts(bindings);
        if (service === null) return unavailable();
        const result = await service.createUser(input.username, input.password, input.role);
        if (result === "created") return noStore(Response.json({ ok: true }));
        return result === "invalid_input"
          ? noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"))
          : noStore(jsonError(409, "CREATE_FAILED", "Create failed."));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/users/role",
      auth: { mode: "required" },
      authorize: adminOnly,
      rateLimit: routeRateLimit("admin.users.write"),
      inputSchema: roleChangeSchema,
      audit: ({ input }) => ({ action: "account.role_change", target: `${normalizeUsername(input.username)} → ${input.role}` }),
      handler: async ({ bindings, principal, input }) => {
        const service = accounts(bindings);
        if (service === null || principal === null) return unavailable();
        return changeAnswer(await service.changeUserRole(principal.userId, input.username, input.role));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/users/delete",
      auth: { mode: "required" },
      authorize: adminOnly,
      rateLimit: routeRateLimit("admin.users.write"),
      inputSchema: deleteSchema,
      audit: ({ input }) => ({ action: "account.delete", target: normalizeUsername(input.username) }),
      handler: async ({ bindings, principal, input }) => {
        const service = accounts(bindings);
        if (service === null || principal === null) return unavailable();
        return changeAnswer(await service.deleteUser(principal.userId, input.username));
      },
    }),
  ];
}
