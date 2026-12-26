import { z } from "zod";
import { hasPermission } from "../../../platform/contracts";
import { defineRoute, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { AREAS, MAX_OFFSET_HOURS, MIN_OFFSET_HOURS } from "../areas";
import { analyticsManifest as manifest } from "../manifest";
import { analyticsSettings } from "./settings";
import { ANALYTICS_TABLES, hourAndDay, listeningNow, points, recordBeat, report } from "./store";

/** V1 has one channel; a made-up name must never create rows. */
const CHANNEL = "default";

function routes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/period`,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl: `public, max-age=${analyticsSettings.defaults.beatSeconds}` },
      inputSchema: z.object({}),
      handler: async () => {
        const { beatSeconds } = await context.readSettings(analyticsSettings);
        return Response.json({ ok: true, seconds: beatSeconds }, { headers: { "cache-control": `public, max-age=${beatSeconds}` } });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/listening`,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: moduleRateLimit(manifest.id, analyticsSettings, "beat"),
      inputSchema: z.object({ area: z.enum(AREAS), offsetHours: z.number().int().min(MIN_OFFSET_HOURS).max(MAX_OFFSET_HOURS) }),
      handler: async ({ input }) => {
        const { beatSeconds, keepDays } = await context.readSettings(analyticsSettings);
        // Counting is the first thing to go when the database is near its limit.
        if (!(await context.busy({ "db.rows_written": 1 }))) {
          await recordBeat(context.database, { channelId: CHANNEL, ...input, periodSeconds: beatSeconds }, Date.now(), keepDays);
        }
        return Response.json({ ok: true, seconds: beatSeconds });
      },
    }),
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/now`,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: moduleRateLimit(manifest.id, analyticsSettings, "read"),
      inputSchema: z.object({}),
      handler: async () => {
        const { beatSeconds, refreshSeconds } = await context.readSettings(analyticsSettings);
        const now = await listeningNow(context.database, CHANNEL, beatSeconds, Date.now());
        return Response.json({ ok: true, now, refreshSeconds }, { headers: { "cache-control": "no-store" } });
      },
    }),
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/report`,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: moduleRateLimit(manifest.id, analyticsSettings, "read"),
      inputSchema: z.object({ days: z.coerce.number().int().min(1).max(1_100).default(7) }),
      handler: async ({ input }) => {
        const { keepDays } = await context.readSettings(analyticsSettings);
        const days = Math.min(input.days, keepDays);
        return Response.json({ ok: true, days, ...(await report(context.database, CHANNEL, days, Date.now())) }, { headers: { "cache-control": "no-store" } });
      },
    }),
  ];
}

export const analyticsServerModule: ServerModule = {
  manifest,
  settings: analyticsSettings,
  migrations: [{ tag: "analytics/0001_create", sql: ANALYTICS_TABLES }],
  routes,
  signals: (context) => ({
    audience: {
      points: (channelId, fromUtcMs, toUtcMs) => points(context.database, channelId, fromUtcMs, toUtcMs),
      hourAndDay: (channelId, nowUtcMs, days) => hourAndDay(context.database, channelId, nowUtcMs, days),
    },
  }),
};

export default analyticsServerModule;
