import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export interface StorageTargetView {
  readonly id: string;
  readonly provider: string;
  readonly enabled: boolean;
  readonly usedBytes: number;
  readonly softCapBytes: number;
}

export interface StorageAdminRuntime {
  list(): Promise<readonly StorageTargetView[]>;
  /** Writes a tiny file, finds it and removes it again. */
  test(targetId: string): Promise<"ok" | "failed" | "not_found">;
}

export interface StorageRouteServices<TBindings> {
  readonly resolveStorageAdmin?: (bindings: TBindings) => StorageAdminRuntime | null;
}

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");

/** `GET /api/admin/storage` and `POST /api/admin/storage/test`, admins only. No address or key ever leaves the server. */
export function createStorageRoutes<TBindings>(services?: StorageRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/storage",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.storage.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const storage = services?.resolveStorageAdmin?.(bindings) ?? null;
        return storage === null ? unavailable() : Response.json({ ok: true, targets: await storage.list() }, { headers: { "cache-control": "no-store" } });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/storage/test",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.storage.test"),
      inputSchema: z.object({ targetId: z.string().min(1).max(64) }).strict(),
      handler: async ({ bindings, input }) => {
        const storage = services?.resolveStorageAdmin?.(bindings) ?? null;
        if (storage === null) return unavailable();
        const result = await storage.test(input.targetId);
        return result === "not_found" ? jsonError(404, "NOT_FOUND", "Not found") : Response.json({ ok: true, connected: result === "ok" });
      },
    }),
  ];
}
