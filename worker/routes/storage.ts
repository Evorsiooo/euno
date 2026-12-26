import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export interface StorageTargetView {
  readonly id: string;
  /** The name the admin gave an added storage; `null` for the files the server keeps itself. */
  readonly name: string | null;
  /** `false` when an added storage's key has to be typed again. */
  readonly usable: boolean;
  readonly provider: string;
  readonly enabled: boolean;
  readonly usedBytes: number;
  readonly softCapBytes: number;
}

export interface NewStorage {
  readonly name: string;
  readonly endpointUrl: string;
  readonly region: string;
  readonly bucket: string;
  readonly publicUrl: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly softCapBytes: number;
}

export interface StorageChange {
  readonly name?: string | undefined;
  readonly publicUrl?: string | undefined;
  readonly enabled?: boolean | undefined;
  readonly softCapBytes?: number | undefined;
  readonly accessKeyId?: string | undefined;
  readonly secretAccessKey?: string | undefined;
}

export interface StorageAdminRuntime {
  list(): Promise<readonly StorageTargetView[]>;
  add(storage: NewStorage): Promise<"added" | "invalid" | "limit">;
  change(targetId: string, change: StorageChange): Promise<"changed" | "invalid" | "not_found">;
  /** Only a storage with no file on it can be removed. */
  remove(targetId: string): Promise<"removed" | "in_use" | "not_found">;
  /** Writes a tiny file, finds it and removes it again. */
  test(targetId: string): Promise<"ok" | "failed" | "not_found">;
}

export interface StorageRouteServices<TBindings> {
  readonly resolveStorageAdmin?: (bindings: TBindings) => StorageAdminRuntime | null;
}

const text = z.string().trim().min(1).max(200);
const address = z.string().trim().max(500);
const bytes = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const addSchema = z
  .object({ name: text.max(60), endpointUrl: address, region: text, bucket: text, publicUrl: address, accessKeyId: text, secretAccessKey: text, softCapBytes: bytes })
  .strict();
const changeSchema = z
  .object({ targetId: z.string().min(1).max(64), name: text.max(60).optional(), publicUrl: address.optional(), enabled: z.boolean().optional(), softCapBytes: bytes.optional(), accessKeyId: text.optional(), secretAccessKey: text.optional() })
  .strict();
const removeSchema = z.object({ targetId: z.string().min(1).max(64) }).strict();

const noStore = { headers: { "cache-control": "no-store" } };
const invalid = (): Response => jsonError(400, "INVALID_INPUT", "Invalid request parameters");
const missing = (): Response => jsonError(404, "NOT_FOUND", "Not found");

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");

/** The Storage page's routes, admins only. No address or key ever leaves the server. */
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
    defineRoute({
      method: "POST",
      path: "/api/admin/storage/add",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.storage.write"),
      inputSchema: addSchema,
      audit: ({ input }) => ({ action: "storage.add", target: input.name }),
      handler: async ({ bindings, input }) => {
        const storage = services?.resolveStorageAdmin?.(bindings) ?? null;
        if (storage === null) return unavailable();
        const result = await storage.add(input);
        if (result === "limit") return jsonError(409, "LIMIT", "No more storage can be added");
        return result === "invalid" ? invalid() : Response.json({ ok: true }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/storage/change",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.storage.write"),
      inputSchema: changeSchema,
      audit: ({ input }) => ({ action: "storage.change", target: input.targetId }),
      handler: async ({ bindings, input }) => {
        const storage = services?.resolveStorageAdmin?.(bindings) ?? null;
        if (storage === null) return unavailable();
        const { targetId, ...change } = input;
        const result = await storage.change(targetId, change);
        if (result === "not_found") return missing();
        return result === "invalid" ? invalid() : Response.json({ ok: true }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/storage/remove",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.storage.write"),
      inputSchema: removeSchema,
      audit: ({ input }) => ({ action: "storage.remove", target: input.targetId }),
      handler: async ({ bindings, input }) => {
        const storage = services?.resolveStorageAdmin?.(bindings) ?? null;
        if (storage === null) return unavailable();
        const result = await storage.remove(input.targetId);
        if (result === "not_found") return missing();
        return result === "in_use" ? jsonError(409, "IN_USE", "Files are still stored there") : Response.json({ ok: true }, noStore);
      },
    }),
  ];
}
