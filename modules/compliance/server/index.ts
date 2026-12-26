import { z } from "zod";
import { hasPermission } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { complianceManifest as manifest } from "../manifest";
import { capped, hasCaps } from "../separation";
import { playsPage, tuningHours } from "./reports";
import { complianceSettings, US_LIMITS } from "./settings";
import { isBlocked } from "./geo";
import { CLAIMS_TABLES, claims, COMPLIANCE_TABLES, rightsOf, saveClaim, saveRights } from "./store";

const CHANNEL = "default";
const DAY_MS = 86_400_000;
const time = z.coerce.number().int().min(0).max(8_640_000_000_000_000);
const trackId = z.string().uuid();
/** An ISRC is twelve letters and digits; hyphens are how people often write it (ifpi.org). Empty removes it. */
const isrc = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, "").toUpperCase())
  .pipe(z.string().regex(/^([A-Z]{2}[A-Z0-9]{3}\d{7})?$/));

const admin = { mode: "required" } as const;
const mayManage = ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "admin:danger");
const noStore = { headers: { "cache-control": "no-store" } };
const notFound = () => jsonError(404, "NOT_FOUND", "Not found");
const badRequest = () => jsonError(400, "INVALID_INPUT", "Invalid request parameters");

function trackRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const read = moduleRateLimit(manifest.id, complianceSettings, "read");
  const write = moduleRateLimit(manifest.id, complianceSettings, "write");
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/track`,
      auth: admin,
      authorize: mayManage,
      rateLimit: read,
      inputSchema: z.object({ trackId }),
      handler: async ({ input }) => {
        const track = (await context.library.tracks([input.trackId])).get(input.trackId);
        if (track === undefined) return notFound();
        const rights = (await rightsOf(context.database, [input.trackId])).get(input.trackId);
        return Response.json({ ok: true, blocked: track.blocked, isrc: rights?.isrc ?? "", label: rights?.label ?? "" }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/track/rights`,
      auth: admin,
      authorize: mayManage,
      rateLimit: write,
      inputSchema: z.object({ trackId, isrc, label: z.string().trim().max(200) }),
      audit: ({ input }) => ({ action: "library.track_edit", target: input.trackId }),
      handler: async ({ input }) => {
        if (!(await context.library.tracks([input.trackId])).has(input.trackId)) return notFound();
        await saveRights(context.database, input.trackId, input);
        return Response.json({ ok: true }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/track/block`,
      auth: admin,
      authorize: mayManage,
      rateLimit: write,
      inputSchema: z.object({ trackId, blocked: z.boolean() }),
      audit: ({ input }) => ({ action: input.blocked ? "library.track_takedown" : "library.track_restore", target: input.trackId }),
      handler: async ({ input }) => ((await context.library.setBlocked(input.trackId, input.blocked)) ? Response.json({ ok: true }, noStore) : notFound()),
    }),
  ];
}

function reportRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const read = moduleRateLimit(manifest.id, complianceSettings, "read");
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/plays`,
      auth: admin,
      authorize: mayManage,
      rateLimit: read,
      inputSchema: z.object({ from: time, to: time }),
      handler: async ({ input }) => {
        const { maxReportDays, reportPageSize } = await context.readSettings(complianceSettings);
        // `to` moves back as the browser pages, so only a period that is too long is refused.
        if (input.to <= input.from || input.to - input.from > maxReportDays * DAY_MS) return badRequest();
        // The history also holds what is only planned; a report says what was played.
        const before = Math.min(input.to, Date.now());
        return Response.json({ ok: true, ...(await playsPage(context, CHANNEL, input.from, before, reportPageSize)) }, noStore);
      },
    }),
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/report-info`,
      auth: admin,
      authorize: mayManage,
      rateLimit: read,
      inputSchema: z.object({ from: time, to: time }),
      handler: async ({ input }) => {
        const settings = await context.readSettings(complianceSettings);
        if (input.to <= input.from || input.to - input.from > settings.maxReportDays * DAY_MS) return badRequest();
        const { serviceName, contactName, streetAddress, cityStateZip, phone, email, transmissionCategory: category } = settings;
        const hours = await tuningHours(context, CHANNEL, input.from, input.to);
        return Response.json({ ok: true, hours, sender: { serviceName, contactName, streetAddress, cityStateZip, phone, email, category } }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/us-limits`,
      auth: admin,
      authorize: mayManage,
      rateLimit: moduleRateLimit(manifest.id, complianceSettings, "write"),
      inputSchema: z.object({}),
      audit: () => ({ action: "settings.save", target: complianceSettings.key }),
      handler: async () => {
        await context.writeSettings(complianceSettings, { ...(await context.readSettings(complianceSettings)), ...US_LIMITS });
        return Response.json({ ok: true }, noStore);
      },
    }),
  ];
}

const day = z.iso.date();
const claim = z.object({
  id: z.string().uuid(),
  receivedDay: day,
  claimant: z.string().trim().min(1).max(200),
  about: z.string().trim().min(1).max(1_000),
  counterDay: z.union([z.literal(""), day]),
  closed: z.boolean(),
});

function claimRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/claims`,
      auth: admin,
      authorize: mayManage,
      rateLimit: moduleRateLimit(manifest.id, complianceSettings, "read"),
      inputSchema: z.object({}),
      handler: async () => {
        const { claimsListed } = await context.readSettings(complianceSettings);
        return Response.json({ ok: true, claims: await claims(context.database, claimsListed) }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/claims/save`,
      auth: admin,
      authorize: mayManage,
      rateLimit: moduleRateLimit(manifest.id, complianceSettings, "write"),
      inputSchema: claim,
      audit: ({ input }) => ({ action: "legal.claim_save", target: input.id }),
      handler: async ({ input }) => {
        await saveClaim(context.database, input);
        return Response.json({ ok: true }, noStore);
      },
    }),
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/public-info`,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl: `public, max-age=${complianceSettings.defaults.contactCacheSeconds}` },
      inputSchema: z.object({}),
      handler: async () => {
        const { copyrightContact, contactCacheSeconds } = await context.readSettings(complianceSettings);
        const cache = contactCacheSeconds === 0 ? "no-store" : `public, max-age=${contactCacheSeconds}`;
        return Response.json({ ok: true, contact: copyrightContact.trim() }, { headers: { "cache-control": cache } });
      },
    }),
  ];
}

export const complianceServerModule: ServerModule = {
  manifest,
  settings: complianceSettings,
  migrations: [
    { tag: "compliance/0001_create", sql: COMPLIANCE_TABLES },
    { tag: "compliance/0002_claims", sql: CLAIMS_TABLES },
  ],
  routes: <TBindings,>(context: ModuleContext) => [...trackRoutes<TBindings>(context), ...reportRoutes<TBindings>(context), ...claimRoutes<TBindings>(context)],
  mayListen: async (context, request) => !isBlocked(request, await context.readSettings(complianceSettings)),
  autoDj: async (context) => {
    const settings = await context.readSettings(complianceSettings);
    const caps = { ...settings, windowMs: settings.limitWindowMinutes * 60_000 };
    return hasCaps(caps) ? { historyMs: caps.windowMs, wrap: (selector) => capped(selector, caps) } : null;
  },
};

export default complianceServerModule;
