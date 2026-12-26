import { z } from "zod";
import {
  DEFAULT_USAGE_SETTINGS,
  SAFE_DATABASE_BATCH_SIZE,
  USAGE_SETTING_BOUNDS,
  hasPermission,
  type SessionPrincipal,
  type UsageEvaluator,
  type UsageLimit,
  type UsageSettingsStore,
} from "../../platform/contracts";
import { notOlder, planViews, recordOf, versionOf, type Sources } from "./planChanges";
import { routeRateLimit } from "./rateLimitSeed";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

/** One provider plan as it stands now: its public facts and the limits it would set. */
export interface UsagePlan {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  readonly checkedOn: string;
  readonly sourceUrl: string;
  readonly limits: readonly UsageLimit[];
  /** The numbers this build ships with, which a plan taken earlier may still have. */
  readonly shippedLimits: readonly UsageLimit[];
}

/** Everything the admin usage routes need, supplied by the host entry. */
export interface UsageAdminServices {
  readonly evaluator: UsageEvaluator;
  readonly settingsStore: UsageSettingsStore;
  readonly plans: () => Promise<readonly UsagePlan[]>;
  readonly registry: Sources;
  /** The voice providers set up on this host. Every provider is counted; only these can be used. */
  readonly voiceProviders?: readonly string[];
}

/** Service resolver for the admin usage and limits routes. */
export interface UsageRouteServices<TBindings> {
  readonly resolveUsageAdmin?: (bindings: TBindings) => UsageAdminServices | null;
}

function isSiteAdmin(principal: SessionPrincipal | null): boolean {
  return hasPermission(principal, "admin:danger");
}

function unavailable(): Response {
  return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
}

const idSchema = z.string().trim().min(1).max(64);
const limitValue = z.number().int().min(0).max(USAGE_SETTING_BOUNDS.limitValueMax).nullable();
const keySchema = z.object({ scope: idSchema, provider: idSchema, metric: idSchema });

const limitSchema = keySchema
  .extend({ softLimit: limitValue, hardLimit: limitValue, enabled: z.boolean() })
  .refine((l) => l.softLimit === null || l.hardLimit === null || l.softLimit <= l.hardLimit);

const settingsSchema = z.object({
  limitsEnabled: z.boolean(),
  protectionEnabled: z.boolean(),
  cacheSeconds: z.number().int().min(USAGE_SETTING_BOUNDS.cacheSeconds.min).max(USAGE_SETTING_BOUNDS.cacheSeconds.max),
  flushIntervalSeconds: z.number().int().min(USAGE_SETTING_BOUNDS.flushIntervalSeconds.min).max(USAGE_SETTING_BOUNDS.flushIntervalSeconds.max),
});

const MAX_CHANGES = SAFE_DATABASE_BATCH_SIZE;

const changeSchema = z
  .object({
    settings: settingsSchema.optional(),
    upsertLimits: z.array(limitSchema).max(MAX_CHANGES).optional(),
    deleteLimits: z.array(keySchema).max(MAX_CHANGES).optional(),
  })
  .strict()
  // One request is one atomic database batch, so it is capped at the batch size.
  .refine((c) => (c.settings === undefined ? 0 : 1) + (c.upsertLimits?.length ?? 0) + (c.deleteLimits?.length ?? 0) <= MAX_CHANGES);

const presetSchema = z
  .object({ presetIds: z.array(idSchema).min(1).max(20), versions: z.record(idSchema, z.string().max(2_000)).optional() })
  .strict();

type Choice = z.infer<typeof presetSchema>;

/** The chosen plans, or the answer to give: one does not exist, or no longer has the numbers the admin saw. */
async function chosenPlans(admin: UsageAdminServices, choice: Choice): Promise<readonly UsagePlan[] | Response> {
  const plans = notOlder(await admin.plans(), await admin.settingsStore.loadPlanRecords());
  const chosen = [...new Set(choice.presetIds)].map((id) => plans.find((plan) => plan.id === id));
  if (!chosen.every((plan) => plan !== undefined)) return jsonError(404, "NOT_FOUND", "Not found");
  const moved = chosen.some((plan) => choice.versions !== undefined && choice.versions[plan.id] !== versionOf(plan));
  return moved ? jsonError(409, "CONFLICT", "This changed. Reload and try again.") : chosen;
}

const recordsOf = (plans: readonly UsagePlan[]) => Object.fromEntries(plans.map((plan) => [plan.id, recordOf(plan)]));

/**
 * Admin usage and limits routes (site-wide, so admins with access to every channel only):
 * `GET /api/admin/usage` shows counters, decisions, settings and presets;
 * `PUT /api/admin/usage` saves master switches, timings and limits in one atomic change;
 * `POST /api/admin/usage/preset` applies one or more provider presets as ordinary editable limits, all or none;
 * `POST /api/admin/usage/preset/keep` keeps the admin's numbers and stops reporting a plan's change.
 */
export function createAdminUsageRoutes<TBindings>(
  services?: UsageRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  const resolve = (bindings: TBindings): UsageAdminServices | null =>
    services?.resolveUsageAdmin ? services.resolveUsageAdmin(bindings) : null;

  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/usage",
      auth: { mode: "required" },
      authorize: ({ principal }) => isSiteAdmin(principal),
      rateLimit: routeRateLimit("admin.usage.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const admin = resolve(bindings);
        if (admin === null) {
          return unavailable();
        }
        const [overview, limits] = await Promise.all([admin.evaluator.overview(), admin.settingsStore.listLimits()]);
        const presets = await planViews(await admin.plans(), limits, admin.settingsStore, admin.registry);
        return Response.json({ ok: true, overview, limits, presets, defaults: DEFAULT_USAGE_SETTINGS, ranges: USAGE_SETTING_BOUNDS, ...(admin.voiceProviders === undefined ? {} : { voiceProviders: admin.voiceProviders }) });
      },
    }),
    defineRoute({
      method: "PUT",
      path: "/api/admin/usage",
      auth: { mode: "required" },
      authorize: ({ principal }) => isSiteAdmin(principal),
      rateLimit: routeRateLimit("admin.usage.write"),
      inputSchema: changeSchema,
      audit: () => ({ action: "usage.save", target: null }),
      handler: async ({ bindings, input }) => {
        const admin = resolve(bindings);
        if (admin === null) {
          return unavailable();
        }
        await admin.settingsStore.saveChange(input);
        admin.evaluator.invalidate();
        return Response.json({ ok: true });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/usage/preset",
      auth: { mode: "required" },
      authorize: ({ principal }) => isSiteAdmin(principal),
      rateLimit: routeRateLimit("admin.usage.preset"),
      inputSchema: presetSchema,
      audit: ({ input }) => ({ action: "usage.preset_applied", target: input.presetIds.join(", ") }),
      handler: async ({ bindings, input }) => {
        const admin = resolve(bindings);
        if (admin === null) {
          return unavailable();
        }
        const chosen = await chosenPlans(admin, input);
        if (chosen instanceof Response) {
          return chosen;
        }
        const limits = chosen.flatMap((plan) => plan.limits);
        await admin.settingsStore.saveChange({ upsertLimits: limits, planRecords: recordsOf(chosen) });
        admin.evaluator.invalidate();
        return Response.json({ ok: true, applied: limits.length });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/usage/preset/keep",
      auth: { mode: "required" },
      authorize: ({ principal }) => isSiteAdmin(principal),
      rateLimit: routeRateLimit("admin.usage.preset"),
      inputSchema: presetSchema,
      audit: ({ input }) => ({ action: "usage.preset_kept", target: input.presetIds.join(", ") }),
      handler: async ({ bindings, input }) => {
        const admin = resolve(bindings);
        if (admin === null) {
          return unavailable();
        }
        const chosen = await chosenPlans(admin, input);
        if (chosen instanceof Response) {
          return chosen;
        }
        await admin.settingsStore.saveChange({ planRecords: recordsOf(chosen) });
        return Response.json({ ok: true });
      },
    }),
  ];
}
