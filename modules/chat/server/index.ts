import { z } from "zod";
import { hasPermission, type SessionPrincipal } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { chatModuleManifest as manifest } from "../manifest";
import { chatSettings as settings } from "./settings";
import { addMessage, CHAT_MIGRATIONS, deleteMessage, isMuted, mutedPeople, muteWriter, recentMessages, unmute } from "./store";

const PREFIX = manifest.apiPrefix;
/** Never longer than the highest lengths the admin can set. */
const words = { name: z.string().trim().min(1).max(256), text: z.string().trim().min(1).max(1_000) };
const messageId = z.object({ id: z.number().int().positive() });

/** An answer to someone's own change says what changed, so their screen shows it before the shared read does. */
const ok = (changed: object = {}) => Response.json({ ok: true, ...changed }, { headers: { "cache-control": "no-store" } });
const gone = () => jsonError(404, "NOT_FOUND", "Not found");
const invalid = () => jsonError(400, "INVALID_INPUT", "Invalid request parameters");

async function tooLong(context: ModuleContext, input: { name: string; text: string }): Promise<boolean> {
  const { nameMaxLength, messageMaxLength } = await context.readSettings(settings);
  return input.name.length > nameMaxLength || input.text.length > messageMaxLength;
}

function publicRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: `${PREFIX}/messages`,
      auth: { mode: "public" },
      authorize: () => true,
      // Every listener gets the same answer, so it is stored and shared: no database work per listener.
      rateLimit: { mode: "cacheable-read", cacheControl: `public, max-age=${settings.defaults.cacheSeconds}` },
      inputSchema: z.object({}),
      handler: async () => {
        const values = await context.readSettings(settings);
        const messages = await recentMessages(context.database, values.shownMessages, values.keepHours, Date.now());
        const { pollSeconds, quietPollSeconds, quietAfterLooks, retryMaxSeconds, retrySpreadPercent, cacheSeconds, nameMaxLength, messageMaxLength } = values;
        const body = { ok: true, messages, pollSeconds, quietPollSeconds, quietAfterLooks, retryMaxSeconds, retrySpreadPercent, cacheSeconds, nameMaxLength, messageMaxLength };
        const cache = values.cacheSeconds === 0 ? "no-store" : `public, max-age=${values.cacheSeconds}`;
        return Response.json(body, { headers: { "cache-control": cache } });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/send`,
      auth: { mode: "public" },
      authorize: () => true,
      botCheck: true,
      rateLimit: moduleRateLimit(manifest.id, settings, "send"),
      inputSchema: z.object({ ...words, browser: z.string().regex(/^[A-Za-z0-9-]{16,64}$/) }),
      handler: async ({ input, request }) => {
        if (await tooLong(context, input)) return invalid();
        const values = await context.readSettings(settings);
        const sender = await context.senderKey(request);
        if (await isMuted(context.database, sender, input.browser, values.muteDays, Date.now())) return jsonError(403, "FORBIDDEN", "Insufficient permissions");
        const message = await addMessage(context.database, { name: input.name, text: input.text, staff: false, sender, browser: input.browser }, values, Date.now());
        return ok({ message });
      },
    }),
  ];
}

const dj = {
  auth: { mode: "required" },
  authorize: ({ principal }: { principal: SessionPrincipal | null }) => hasPermission(principal, "studio:control", "default"),
} as const;
const admin = {
  auth: { mode: "required" },
  authorize: ({ principal }: { principal: SessionPrincipal | null }) => hasPermission(principal, "admin:danger"),
} as const;

function djRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "POST",
      path: `${PREFIX}/say`,
      ...dj,
      rateLimit: moduleRateLimit(manifest.id, settings, "staff"),
      inputSchema: z.object(words),
      handler: async ({ input, principal }) => {
        if (principal === null) return jsonError(401, "UNAUTHORIZED", "Authentication required");
        // An account stored here writes under its own name, whatever the browser sends. A sign-in from another
        // site has no stored name, so that person types one.
        const account = await context.describeUser(principal.userId);
        const name = account ?? input.name;
        const values = await context.readSettings(settings);
        if (input.text.length > values.messageMaxLength || (account === null && name.length > values.nameMaxLength)) return invalid();
        const message = await addMessage(context.database, { name, text: input.text, staff: true, sender: "", browser: "" }, values, Date.now());
        return ok({ message });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/delete`,
      ...dj,
      rateLimit: moduleRateLimit(manifest.id, settings, "staff"),
      inputSchema: messageId,
      handler: async ({ input }) => ((await deleteMessage(context.database, input.id)) ? ok({ removed: [input.id] }) : gone()),
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/mute`,
      ...dj,
      rateLimit: moduleRateLimit(manifest.id, settings, "staff"),
      inputSchema: messageId,
      audit: () => ({ action: "module.change", target: "Chat: muted a listener" }),
      handler: async ({ input }) => {
        const { muteDays } = await context.readSettings(settings);
        const removed = await muteWriter(context.database, input.id, muteDays, Date.now());
        return removed === null ? gone() : ok({ removed });
      },
    }),
  ];
}

function adminRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: `${PREFIX}/muted`,
      ...admin,
      rateLimit: moduleRateLimit(manifest.id, settings, "staff"),
      inputSchema: z.object({}),
      handler: async () => {
        const { muteDays, listedMuted } = await context.readSettings(settings);
        return Response.json({ ok: true, muted: await mutedPeople(context.database, muteDays, listedMuted, Date.now()) }, { headers: { "cache-control": "no-store" } });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/unmute`,
      ...admin,
      rateLimit: moduleRateLimit(manifest.id, settings, "staff"),
      inputSchema: z.object({ id: z.string().min(1).max(64) }),
      audit: () => ({ action: "module.change", target: "Chat: unmuted a listener" }),
      handler: async ({ input }) => ((await unmute(context.database, input.id)) ? ok() : gone()),
    }),
  ];
}

export const chatServerModule: ServerModule = {
  manifest,
  settings,
  migrations: CHAT_MIGRATIONS,
  routes: <TBindings>(context: ModuleContext) => [...publicRoutes<TBindings>(context), ...djRoutes<TBindings>(context), ...adminRoutes<TBindings>(context)],
};

export default chatServerModule;
