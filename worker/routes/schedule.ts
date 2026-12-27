import type { BroadcastSlot } from "../../core";
import { z } from "zod";
import type { ShowRepeat } from "../../core";
import { hasPermission } from "../../platform/contracts";
import { SERVER_GROUP, publicCacheControl } from "../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";
import type { SettingsRouteServices } from "./settings";

/** One show as the admin screen needs it. */
export interface AdminShow {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly djs: readonly { readonly id: string; readonly username: string }[];
  readonly startDate: string;
  readonly startTime: string;
  readonly durationMinutes: number;
  readonly repeat: ShowRepeat;
  readonly untilDate: string | null;
  readonly skipDates: readonly string[];
  readonly playlistId: string | null;
  readonly artworkUrl: string | null;
}

export interface SaveShowInput {
  readonly id?: string | undefined;
  readonly title: string;
  readonly description: string;
  readonly djIds: readonly string[];
  readonly startDate: string;
  readonly startTime: string;
  readonly durationMinutes: number;
  readonly repeat: ShowRepeat;
  readonly untilDate: string | null;
  readonly skipDates: readonly string[];
  readonly playlistId?: string | null | undefined;
}

/** The public schedule answer (documented in docs/architecture.md, "Schedule"). */
export interface PublicSchedule {
  readonly serverTimeUtcMs: number;
  readonly timeZone: string;
  readonly fromUtcMs: number;
  readonly toUtcMs: number;
  /** Later shows were left out because of the admin's list limit; `toUtcMs` is then the first one left out. */
  readonly cut: boolean;
  readonly shows: readonly {
    readonly showId: string;
    readonly title: string;
    readonly description: string;
    readonly hosts: readonly string[];
    readonly artworkUrl: string | null;
    readonly startUtcMs: number;
    readonly endUtcMs: number;
  }[];
}

/** What the schedule routes need from the host (built in `worker/schedule.ts`). */
export interface SlotState {
  readonly nowUtcMs: number;
  readonly timeZone: string;
  readonly open: boolean;
  readonly slot: BroadcastSlot | null;
  readonly warnMinutes: number;
}

export interface ScheduleRuntime {
  admin(): Promise<{ readonly timeZone: string; readonly shows: readonly AdminShow[]; readonly people: readonly { readonly id: string; readonly username: string }[] }>;
  save(
    input: SaveShowInput,
  ): Promise<
    | { readonly result: "saved"; readonly id: string }
    | { readonly result: "conflict"; readonly conflict: { readonly showId: string; readonly title: string; readonly startUtcMs: number } }
    | { readonly result: "invalid" | "not_found" | "busy" }
  >;
  remove(input: { readonly id: string; readonly scope: "all" | "one" | "later"; readonly date?: string | undefined }): Promise<"done" | "not_found" | "invalid" | "busy">;
  publicSchedule(): Promise<PublicSchedule>;
  /** This person's show that may be broadcast now (`open`), or else their next one. */
  slot(userId: string): Promise<SlotState>;
  /** Whether this person is on the show the host is running (who may co-host without being asked). */
  sharesShow(userId: string, hostId: string): Promise<boolean>;
}

export interface ScheduleRouteServices<TBindings> {
  readonly resolveSchedule?: (bindings: TBindings) => ScheduleRuntime | null;
}

const idSchema = z.string().regex(/^[0-9a-f-]{36}$/);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const saveSchema = z
  .object({
    id: idSchema.optional(),
    title: z.string().max(5_000),
    description: z.string().max(10_000),
    djIds: z.array(idSchema).max(200),
    startDate: dateSchema,
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    durationMinutes: z.number().int(),
    repeat: z.enum(["none", "weekly", "biweekly"]),
    untilDate: dateSchema.nullable(),
    skipDates: z.array(dateSchema).max(5_000),
    playlistId: idSchema.nullable().optional(),
  })
  .strict();
const deleteSchema = z.object({ id: idSchema, scope: z.enum(["all", "one", "later"]), date: dateSchema.optional() }).strict();

function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * The schedule routes (ux-spec 3.3 and 5.4): a public cached read, and admin routes to list, save and delete shows. Admin
 * routes need `schedule:write` and are never cached.
 */
export function createScheduleRoutes<TBindings>(services?: ScheduleRouteServices<TBindings> & SettingsRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const schedule = (bindings: TBindings) => services?.resolveSchedule?.(bindings) ?? null;
  const unavailable = () => noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
  const invalid = () => noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"));
  const allowed = ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "schedule:write");
  return [
    defineRoute({
      method: "GET",
      path: "/api/schedule",
      auth: { mode: "public" },
      authorize: () => true,
      // The seed cache time; the admin's saved `server` value replaces it in the handler (as on /api/health).
      rateLimit: { mode: "cacheable-read", cacheControl: publicCacheControl(SERVER_GROUP.defaults) },
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const runtime = schedule(bindings);
        if (runtime === null) return unavailable();
        const server = await services?.resolveSettings?.(bindings)?.get("server");
        return Response.json(
          { ok: true, ...(await runtime.publicSchedule()) },
          server === undefined ? undefined : { headers: { "cache-control": publicCacheControl(server) } },
        );
      },
    }),
    defineRoute({
      method: "GET",
      path: "/api/admin/schedule",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.schedule.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const runtime = schedule(bindings);
        if (runtime === null) return unavailable();
        return noStore(Response.json({ ok: true, ...(await runtime.admin()) }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/schedule/save",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.schedule.write"),
      inputSchema: saveSchema,
      // A new show has no id yet, so it is named by its title.
      audit: ({ input }) => ({ action: "schedule.show_save", target: input.id ?? input.title.trim() }),
      handler: async ({ bindings, input }) => {
        const runtime = schedule(bindings);
        if (runtime === null) return unavailable();
        const answer = await runtime.save(input);
        switch (answer.result) {
          case "saved":
            return noStore(Response.json({ ok: true, id: answer.id }));
          case "conflict":
            return noStore(jsonError(409, "SCHEDULE_CONFLICT", "This overlaps another show.", undefined, { conflict: answer.conflict }));
          case "not_found":
            return noStore(jsonError(404, "NOT_FOUND", "Not found"));
          case "busy":
            return noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
          default:
            return invalid();
        }
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/schedule/delete",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.schedule.write"),
      inputSchema: deleteSchema,
      audit: ({ input }) => ({ action: "schedule.show_delete", target: input.id }),
      handler: async ({ bindings, input }) => {
        const runtime = schedule(bindings);
        if (runtime === null) return unavailable();
        const result = await runtime.remove(input);
        if (result === "done") return noStore(Response.json({ ok: true }));
        if (result === "not_found") return noStore(jsonError(404, "NOT_FOUND", "Not found"));
        return result === "busy" ? noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable")) : invalid();
      },
    }),
  ];
}
