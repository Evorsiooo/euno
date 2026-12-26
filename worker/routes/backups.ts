import { z } from "zod";
import { hasPermission, type BackupPreset, type BackupSummary, type SessionPrincipal } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export interface NewBackupStorage {
  readonly endpointUrl: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

export interface BackupStatus {
  readonly progress: { readonly kind: "backup" | "restore"; readonly phase: string; readonly files: number; readonly missing?: number; readonly names?: readonly string[]; readonly stopped?: string; readonly skipped?: number } | null;
  readonly lastFinishedUtcMs: number | null;
  readonly error: string | null;
}

/** What the backup routes need from the host (built in `worker/backups/runtime.ts`). No key ever leaves the server. */
export interface BackupRuntime {
  view(): Promise<BackupStatus & { readonly preset: BackupPreset; readonly storage: { readonly endpointUrl: string; readonly bucket: string; readonly usable: boolean } | null }>;
  list(): Promise<readonly BackupSummary[] | null>;
  connect(storage: NewBackupStorage): Promise<"saved" | "invalid" | "failed">;
  /** Forgets the storage. What is in it stays. */
  disconnect(): Promise<void>;
  start(preset?: BackupPreset): Promise<boolean>;
  step(): Promise<BackupStatus>;
  restore(id: string, userId: string): Promise<"started" | "busy" | "not_found">;
  /** `accept`: also forget that a stopped restore left the station incomplete. */
  cancel(accept: boolean): Promise<void>;
}

export interface BackupRouteServices<TBindings> {
  readonly resolveBackups?: (bindings: TBindings) => BackupRuntime | null;
}

const text = z.string().trim().min(1).max(200);
const storageSchema = z.object({ endpointUrl: z.string().trim().max(500), region: text, bucket: text, accessKeyId: text, secretAccessKey: text }).strict();
const startSchema = z.object({ preset: z.enum(["full", "light"]).optional() }).strict();
const restoreSchema = z.object({ id: z.string().regex(/^[A-Za-z0-9-]{1,64}$/) }).strict();
const empty = z.object({}).strict();
const cancelSchema = z.object({ accept: z.boolean().optional() }).strict();

const answer = (body: object): Response => Response.json({ ok: true, ...body }, { headers: { "cache-control": "no-store" } });
const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");

/** Backups (ux-spec 8). Site admins only; modules are refused these altogether (`worker/moduleApi.ts`). */
export function createBackupRoutes<TBindings>(services?: BackupRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const admin = ({ principal }: { principal: SessionPrincipal | null }): boolean => hasPermission(principal, "admin:danger");
  const runtimeFor = (bindings: TBindings): BackupRuntime | null => services?.resolveBackups?.(bindings) ?? null;

  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/backups",
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: routeRateLimit("admin.backups.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const runtime = runtimeFor(bindings);
        if (runtime === null) return unavailable();
        const view = await runtime.view();
        return answer({ ...view, backups: view.storage === null ? [] : await runtime.list() });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/backups/storage",
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: routeRateLimit("admin.backups.write"),
      inputSchema: storageSchema,
      audit: ({ input }) => ({ action: "backups.storage", target: input.bucket }),
      handler: async ({ bindings, input }) => {
        const runtime = runtimeFor(bindings);
        if (runtime === null) return unavailable();
        const result = await runtime.connect(input);
        if (result === "invalid") return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
        return result === "failed" ? jsonError(502, "STORAGE_UNREACHABLE", "That storage did not answer") : answer({});
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/backups/disconnect",
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: routeRateLimit("admin.backups.write"),
      inputSchema: empty,
      audit: () => ({ action: "backups.storage", target: null }),
      handler: async ({ bindings }) => {
        const runtime = runtimeFor(bindings);
        if (runtime === null) return unavailable();
        await runtime.disconnect();
        return answer({});
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/backups/start",
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: routeRateLimit("admin.backups.write"),
      inputSchema: startSchema,
      audit: () => ({ action: "backups.start", target: null }),
      handler: async ({ bindings, input }) => {
        const runtime = runtimeFor(bindings);
        if (runtime === null) return unavailable();
        return (await runtime.start(input.preset)) ? answer({}) : jsonError(409, "BUSY", "Something is already under way");
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/backups/step",
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: routeRateLimit("admin.backups.step"),
      inputSchema: empty,
      handler: async ({ bindings }) => {
        const runtime = runtimeFor(bindings);
        return runtime === null ? unavailable() : answer(await runtime.step());
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/backups/restore",
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: routeRateLimit("admin.backups.write"),
      inputSchema: restoreSchema,
      audit: ({ input }) => ({ action: "backups.restore", target: input.id }),
      handler: async ({ bindings, principal, input }) => {
        const runtime = runtimeFor(bindings);
        if (runtime === null || principal === null) return unavailable();
        const result = await runtime.restore(input.id, principal.userId);
        if (result === "not_found") return jsonError(404, "NOT_FOUND", "Not found");
        return result === "busy" ? jsonError(409, "BUSY", "Something is already under way") : answer({});
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/backups/cancel",
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: routeRateLimit("admin.backups.write"),
      inputSchema: cancelSchema,
      audit: () => ({ action: "backups.cancel", target: null }),
      handler: async ({ bindings, input }) => {
        const runtime = runtimeFor(bindings);
        if (runtime === null) return unavailable();
        await runtime.cancel(input.accept === true);
        return answer({});
      },
    }),
  ];
}
