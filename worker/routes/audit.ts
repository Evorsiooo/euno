import { z } from "zod";
import { hasPermission, normalizeUsername, type AuditAction, type AuditActorKind, type AuditEntry, type AuditQuery } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

/** What the audit routes need from the host (built in `worker/audit.ts`). */
export interface AuditRuntime {
  /** Adds an entry for a change that just succeeded. Never throws. */
  record(principal: Parameters<typeof hasPermission>[0], audit: { readonly action: AuditAction; readonly target: string | null }, actorKind?: AuditActorKind): Promise<void>;
  /** One page, newest first. `more` says whether an older page exists. */
  list(query: Omit<AuditQuery, "limit">): Promise<{ readonly entries: readonly AuditEntry[]; readonly more: boolean }>;
}

export interface AuditRouteServices<TBindings> {
  readonly resolveAudit?: (bindings: TBindings) => AuditRuntime | null;
}

const timeSchema = z.coerce.number().int().min(0).max(8_640_000_000_000_000);
const cursorSchema = z.string().regex(/^\d{1,16}\.\d{1,16}$/);
const querySchema = z.object({
  from: timeSchema.optional(),
  to: timeSchema.optional(),
  actor: z.string().min(1).max(256).optional(),
  before: cursorSchema.optional(),
});

/** What the screen needs of one entry. No ids and no account ids leave the server. */
export interface AuditRow {
  readonly atUtcMs: number;
  readonly actor: string;
  readonly actorKind: AuditActorKind;
  readonly action: AuditAction;
  readonly target: string | null;
}

function toRow(entry: AuditEntry): AuditRow {
  return { atUtcMs: entry.atUtcMs, actor: entry.actorName, actorKind: entry.actorKind, action: entry.action, target: entry.target };
}

function queryOf(input: z.infer<typeof querySchema>): Omit<AuditQuery, "limit"> {
  const [atUtcMs = 0, id = 0] = input.before?.split(".").map(Number) ?? [];
  return {
    ...(input.from === undefined ? {} : { fromUtcMs: input.from }),
    ...(input.to === undefined ? {} : { toUtcMs: input.to }),
    ...(input.actor === undefined ? {} : { actorName: normalizeUsername(input.actor) }),
    ...(input.before === undefined ? {} : { before: { atUtcMs, id } }),
  };
}

/** `GET /api/admin/audit`: the change history, newest first, for site-wide admins only. */
export function createAuditRoutes<TBindings>(services?: AuditRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/audit",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.audit.read"),
      inputSchema: querySchema,
      handler: async ({ bindings, input }) => {
        const audit = services?.resolveAudit?.(bindings) ?? null;
        const headers = { "cache-control": "no-store" };
        if (audit === null) {
          const answer = jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
          answer.headers.set("cache-control", "no-store");
          return answer;
        }
        const page = await audit.list(queryOf(input));
        const last = page.entries.at(-1);
        return Response.json(
          { ok: true, entries: page.entries.map(toRow), next: page.more && last !== undefined ? `${last.atUtcMs}.${last.id}` : null },
          { headers },
        );
      },
    }),
  ];
}
