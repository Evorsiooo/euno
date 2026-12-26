import { z } from "zod";
import { hasPermission } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { reportsModuleManifest as manifest } from "../manifest";
import { reportsSettings as settings } from "./settings";
import { addReport, isMuted, listReports, markReport, muteSender, REASONS, REPORT_MIGRATIONS } from "./store";

const id = z.string().min(1).max(100);
/** Never longer than the highest length the admin can set. */
const sent = z.object({
  reason: z.enum(REASONS),
  note: z.string().trim().max(2_000),
  trackId: id.nullable(),
  replayId: id.nullable(),
  /** A random id the listener's browser made and keeps, so muting outlasts a change of address. */
  browser: z.string().regex(/^[A-Za-z0-9-]{16,64}$/),
});

/** What was playing, in words. A replay's page names the replay; an unknown id gives nothing. */
async function subjectOf(context: ModuleContext, input: { trackId: string | null; replayId: string | null }): Promise<string> {
  if (input.replayId !== null) {
    const title = await context.describeReplay(input.replayId);
    return title === null ? "" : `Replay: ${title}`;
  }
  if (input.trackId === null) return "";
  const track = (await context.describeTracks([input.trackId])).get(input.trackId);
  return track === undefined ? "" : [track.title, track.artist].filter((part) => part !== "").join(" by ");
}

function sendRoute<TBindings>(context: ModuleContext): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: `${manifest.apiPrefix}/send`,
    auth: { mode: "public" },
    authorize: () => true,
    botCheck: true,
    rateLimit: moduleRateLimit(manifest.id, settings, "send"),
    inputSchema: sent,
    handler: async ({ input, request }) => {
      const values = await context.readSettings(settings);
      if (input.note.length > values.noteMaxLength) return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
      const sender = await context.senderKey(request);
      // A muted sender is answered like anyone else, so muting is not something to work around.
      if (await isMuted(context.database, sender, input.browser)) return Response.json({ ok: true });
      const report = { reason: input.reason, note: input.note, subject: await subjectOf(context, input), sender, browser: input.browser };
      await addReport(context.database, report, values, Date.now());
      return Response.json({ ok: true });
    },
  });
}

const admin = { auth: { mode: "required" }, authorize: ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "admin:danger") } as const;

function adminRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const gone = () => jsonError(404, "NOT_FOUND", "Not found");
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/list`,
      ...admin,
      rateLimit: moduleRateLimit(manifest.id, settings, "read"),
      inputSchema: z.object({ done: z.enum(["0", "1"]).default("0"), before: z.string().regex(/^\d{1,16}:[A-Za-z0-9-]{1,64}$/).optional() }),
      handler: async ({ input }) => {
        const { pageSize } = await context.readSettings(settings);
        const page = await listReports(context.database, input.done === "1", input.before ?? null, pageSize);
        return Response.json({ ok: true, ...page }, { headers: { "cache-control": "no-store" } });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/done`,
      ...admin,
      rateLimit: moduleRateLimit(manifest.id, settings, "write"),
      inputSchema: z.object({ id, done: z.boolean() }),
      handler: async ({ input }) => ((await markReport(context.database, input.id, input.done)) ? Response.json({ ok: true }) : gone()),
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/mute`,
      ...admin,
      rateLimit: moduleRateLimit(manifest.id, settings, "write"),
      inputSchema: z.object({ id, muted: z.boolean() }),
      audit: ({ input }) => ({ action: "module.change", target: input.muted ? "Reports: muted a sender" : "Reports: unmuted a sender" }),
      handler: async ({ input }) => ((await muteSender(context.database, input.id, input.muted, Date.now())) ? Response.json({ ok: true }) : gone()),
    }),
  ];
}

export const reportsServerModule: ServerModule = {
  manifest,
  settings,
  migrations: REPORT_MIGRATIONS,
  routes: <TBindings>(context: ModuleContext) => [sendRoute<TBindings>(context), ...adminRoutes<TBindings>(context)],
};

export default reportsServerModule;
