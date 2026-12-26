import { z } from "zod";
import { hasPermission, type SessionPrincipal } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export interface ConnectionField {
  /** The host value it replaces, and the key it is stored under. */
  readonly name: string;
  readonly label: string;
  readonly secret?: boolean;
  readonly optional?: boolean;
  readonly hint?: string;
  /** An address the server or a visitor's browser is sent to. */
  readonly address?: boolean;
}

export interface ConnectionKind {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  /** It decides who gets in: the password is asked again. */
  readonly sensitive: boolean;
  readonly fields: readonly ConnectionField[];
}

export type ConnectionValues = Readonly<Record<string, string>>;

/** What the website shows of one: never a secret, only whether it is there. */
export interface ConnectionView extends Omit<ConnectionKind, "fields"> {
  readonly configured: boolean;
  /** False when its secrets can no longer be opened (the session secret changed): they have to be typed again. */
  readonly readable: boolean;
  readonly fields: readonly (Omit<ConnectionField, "address"> & { readonly value: string; readonly set: boolean })[];
}

export interface ConnectionsAdmin {
  /** Whether the password is asked again for it; `null` for a name that is none of them. */
  sensitive(id: string): boolean | null;
  list(): Promise<readonly ConnectionView[]>;
  save(id: string, typed: ConnectionValues): Promise<"saved" | "invalid" | "not_found">;
  remove(id: string): Promise<"removed" | "not_found">;
}

export interface ConnectionsRuntime extends ConnectionsAdmin {
  /** The signed-in person's own password, for a change that decides who gets in. */
  confirmPassword(userId: string, password: string): Promise<boolean>;
}

export interface ConnectionRouteServices<TBindings> {
  readonly resolveConnections?: (bindings: TBindings) => ConnectionsRuntime | null;
}

const id = z.string().min(1).max(40);
const password = z.string().max(1_000).optional();
const saveSchema = z.object({ id, values: z.record(z.string().max(60), z.string().max(4_096)), currentPassword: password }).strict();
const removeSchema = z.object({ id, currentPassword: password }).strict();

const noStore = { headers: { "cache-control": "no-store" } };
const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
const missing = (): Response => jsonError(404, "NOT_FOUND", "Not found");

/** `null` when the change may go ahead. */
async function refused(connections: ConnectionsRuntime, principal: SessionPrincipal | null, target: string, typed: string | undefined): Promise<Response | null> {
  const sensitive = connections.sensitive(target);
  if (sensitive === null) return missing();
  if (!sensitive) return null;
  const ok = principal !== null && (await connections.confirmPassword(principal.userId, typed ?? ""));
  return ok ? null : jsonError(403, "PASSWORD_REQUIRED", "Check your password and try again.");
}

/** Accounts at outside services, admins only. No secret ever leaves the server. */
export function createConnectionRoutes<TBindings>(services?: ConnectionRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/connections",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.connections.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const connections = services?.resolveConnections?.(bindings) ?? null;
        return connections === null ? unavailable() : Response.json({ ok: true, connections: await connections.list() }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/connections/save",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.connections.write"),
      inputSchema: saveSchema,
      audit: ({ input }) => ({ action: "connection.save", target: input.id }),
      handler: async ({ bindings, principal, input }) => {
        const connections = services?.resolveConnections?.(bindings) ?? null;
        if (connections === null) return unavailable();
        const no = await refused(connections, principal, input.id, input.currentPassword);
        if (no !== null) return no;
        const result = await connections.save(input.id, input.values);
        if (result === "not_found") return missing();
        return result === "invalid" ? jsonError(400, "INVALID_INPUT", "Invalid request parameters") : Response.json({ ok: true }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/connections/remove",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.connections.write"),
      inputSchema: removeSchema,
      audit: ({ input }) => ({ action: "connection.remove", target: input.id }),
      handler: async ({ bindings, principal, input }) => {
        const connections = services?.resolveConnections?.(bindings) ?? null;
        if (connections === null) return unavailable();
        const no = await refused(connections, principal, input.id, input.currentPassword);
        if (no !== null) return no;
        return (await connections.remove(input.id)) === "removed" ? Response.json({ ok: true }, noStore) : missing();
      },
    }),
  ];
}
