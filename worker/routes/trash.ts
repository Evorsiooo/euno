import { z } from "zod";
import { hasPermission, type SessionPrincipal, type TrashedTrack } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

/** What the trash routes need from the host (built in `worker/trash.ts`). */
export interface TrashRuntime {
  /** Most recently removed first. `total` and `bytes` are for the whole trash. */
  list(after?: { readonly deletedAtUtcMs: number; readonly id: string }): Promise<{ readonly tracks: readonly TrashedTrack[]; readonly more: boolean; readonly total: number; readonly bytes: number; readonly keepDays: number }>;
  restore(ids: readonly string[]): Promise<number>;
  /** Deletes the first batch of these for good and says how many it took, so one request stays small. */
  deleteForGood(ids: readonly string[]): Promise<number>;
  /** Deletes one batch for good of what was removed before `before`; `more` while some of that is left. */
  empty(before: number): Promise<{ readonly removed: number; readonly more: boolean }>;
}

export interface TrashRouteServices<TBindings> {
  readonly resolveTrash?: (bindings: TBindings) => TrashRuntime | null;
}

const idSchema = z.string().min(1).max(64);
const idsSchema = z.object({ ids: z.array(idSchema).min(1).max(90) }).strict();
/** `<removed at>.<id>` of the last row of the page before. */
const AFTER = /^(\d{1,15})\.([A-Za-z0-9-]{1,64})$/;

const noStore = (response: Response): Response => {
  response.headers.set("cache-control", "no-store");
  return response;
};

/**
 * The song trash (ux-spec 5.2). Whoever may change the library sees it and puts songs back; deleting for good needs a
 * site admin, and modules are refused these changes altogether (`worker/moduleApi.ts`).
 */
export function createTrashRoutes<TBindings>(services?: TrashRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const trash = (bindings: TBindings): TrashRuntime | null => services?.resolveTrash?.(bindings) ?? null;
  const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
  const mayChange = ({ principal }: { principal: SessionPrincipal | null }): boolean => hasPermission(principal, "library:write");
  const mayDelete = ({ principal }: { principal: SessionPrincipal | null }): boolean => hasPermission(principal, "admin:danger");

  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/trash",
      auth: { mode: "required" },
      authorize: mayChange,
      rateLimit: routeRateLimit("admin.library.read"),
      inputSchema: z.object({ after: z.string().regex(AFTER).optional() }),
      handler: async ({ bindings, input }) => {
        const runtime = trash(bindings);
        if (runtime === null) return unavailable();
        const found = input.after === undefined ? null : AFTER.exec(input.after);
        const page = await runtime.list(found === null ? undefined : { deletedAtUtcMs: Number(found[1]), id: found[2] ?? "" });
        const last = page.tracks.at(-1);
        const next = page.more && last !== undefined ? `${last.deletedAtUtcMs}.${last.id}` : null;
        return noStore(Response.json({ ok: true, tracks: page.tracks, next, total: page.total, bytes: page.bytes, keepDays: page.keepDays }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/trash/restore",
      auth: { mode: "required" },
      authorize: mayChange,
      rateLimit: routeRateLimit("admin.library.write"),
      inputSchema: idsSchema,
      audit: ({ input }) => ({ action: "trash.restore", target: String(new Set(input.ids).size) }),
      handler: async ({ bindings, input }) => {
        const runtime = trash(bindings);
        if (runtime === null) return unavailable();
        const restored = await runtime.restore([...new Set(input.ids)]);
        return noStore(restored > 0 ? Response.json({ ok: true, restored }) : jsonError(404, "NOT_FOUND", "Not found"));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/trash/delete",
      auth: { mode: "required" },
      authorize: mayDelete,
      rateLimit: routeRateLimit("admin.library.write"),
      inputSchema: idsSchema,
      audit: ({ input }) => ({ action: "trash.delete", target: String(new Set(input.ids).size) }),
      handler: async ({ bindings, input }) => {
        const runtime = trash(bindings);
        if (runtime === null) return unavailable();
        return noStore(Response.json({ ok: true, taken: await runtime.deleteForGood([...new Set(input.ids)]) }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/trash/empty",
      auth: { mode: "required" },
      authorize: mayDelete,
      rateLimit: routeRateLimit("admin.library.write"),
      // Only what was in the trash when the question was asked: songs removed meanwhile stay.
      inputSchema: z.object({ before: z.number().int().min(0) }).strict(),
      audit: () => ({ action: "trash.empty", target: null }),
      handler: async ({ bindings, input }) => {
        const runtime = trash(bindings);
        if (runtime === null) return unavailable();
        return noStore(Response.json({ ok: true, ...(await runtime.empty(input.before)) }));
      },
    }),
  ];
}
