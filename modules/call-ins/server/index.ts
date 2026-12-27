import { z } from "zod";
import { hasPermission, sha256Hex, type SessionPrincipal } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { callInsModuleManifest as manifest } from "../manifest";
import { currentCallers, endCall, joinFor, setRoomMute, takingCalls } from "./calls";
import { callInsSettings as settings } from "./settings";
import { addCaller, airCaller, CALL_MIGRATIONS, findCaller, forgetJoin, muteCaller, setDeskShow, touchCaller, type Caller } from "./store";

const PREFIX = manifest.apiPrefix;
const id = z.string().uuid();
/** A caller proves who they are with the key they got when they asked. */
const own = z.object({ id, key: id });

const ok = (body: object = {}) => Response.json({ ok: true, ...body }, { headers: { "cache-control": "no-store" } });
const gone = () => jsonError(404, "NOT_FOUND", "Not found");
const refused = () => jsonError(409, "CONFLICT", "Calls are not being taken");

/** The caller behind an id and key whose call is still going, or null. */
async function callerOf(context: ModuleContext, input: { id: string; key: string }, now: number): Promise<Caller | null> {
  const caller = (await currentCallers(context, now)).find((other) => other.id === input.id);
  return caller === undefined || caller.keyHash !== (await sha256Hex(input.key)) ? null : caller;
}

function openRoute<TBindings>(context: ModuleContext): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: `${PREFIX}/open`,
    auth: { mode: "public" },
    authorize: () => true,
    // The same answer for everyone, stored and shared.
    rateLimit: { mode: "cacheable-read", cacheControl: `public, max-age=${settings.defaults.cacheSeconds}` },
    inputSchema: z.object({}),
    handler: async () => {
      const { openPollSeconds, cacheSeconds, nameMaxLength } = await context.readSettings(settings);
      const cache = cacheSeconds === 0 ? "no-store" : `public, max-age=${cacheSeconds}`;
      return Response.json({ ok: true, open: await takingCalls(context), openPollSeconds, nameMaxLength }, { headers: { "cache-control": cache } });
    },
  });
}

function askRoute<TBindings>(context: ModuleContext): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: `${PREFIX}/ask`,
    auth: { mode: "public" },
    authorize: () => true,
    botCheck: true,
    rateLimit: moduleRateLimit(manifest.id, settings, "ask"),
    inputSchema: z.object({ name: z.string().trim().min(1).max(60) }),
    handler: async ({ input }) => {
      const values = await context.readSettings(settings);
      if (input.name.length > values.nameMaxLength) return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
      const now = Date.now();
      const show = (await context.voice?.show()) ?? null;
      if (show === null || !(await takingCalls(context))) return refused();
      const waiting = (await currentCallers(context, now)).filter((caller) => caller.status === "waiting");
      if (waiting.length >= values.maxWaiting) return refused();
      const caller = { id: crypto.randomUUID(), key: crypto.randomUUID() };
      await addCaller(context.database, { id: caller.id, showId: show.id, keyHash: await sha256Hex(caller.key), name: input.name }, now - values.goneSeconds * 1_000, now);
      return ok({ ...caller, pollSeconds: values.callerPollSeconds, renewBeforeSeconds: values.renewBeforeSeconds });
    },
  });
}

function callerRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const shared = { method: "POST", auth: { mode: "public" }, authorize: () => true, rateLimit: moduleRateLimit(manifest.id, settings, "caller"), inputSchema: own } as const;
  return [
    defineRoute({
      ...shared,
      path: `${PREFIX}/mine`,
      handler: async ({ input }) => {
        const now = Date.now();
        const caller = await callerOf(context, input, now);
        if (caller === null) return ok({ status: "ended", muted: false, providerId: null });
        await touchCaller(context.database, caller.id, now);
        const providerId = caller.status === "air" ? (((await context.voice?.show()) ?? null)?.providerId ?? null) : null;
        // No saved join: none was fetched yet, or an unmute forgot it. The page connects again, however quick the mute was.
        return ok({ status: caller.status, muted: caller.muted, providerId, rejoin: caller.status === "air" && caller.join === null });
      },
    }),
    defineRoute({
      ...shared,
      path: `${PREFIX}/join`,
      handler: async ({ input }) => {
        const now = Date.now();
        const caller = await callerOf(context, input, now);
        if (caller === null || caller.status !== "air") return refused();
        const join = await joinFor(context, caller, now);
        return join === null ? refused() : ok({ join });
      },
    }),
    defineRoute({
      ...shared,
      path: `${PREFIX}/leave`,
      handler: async ({ input }) => {
        const caller = await callerOf(context, input, Date.now());
        if (caller !== null) await endCall(context, caller.id);
        return ok();
      },
    }),
  ];
}

const dj = {
  auth: { mode: "required" },
  authorize: ({ principal }: { principal: SessionPrincipal | null }) => hasPermission(principal, "studio:control", "default"),
} as const;

/** The calls of a show are its DJ's to handle; admins may step in. */
async function onDesk(context: ModuleContext, principal: SessionPrincipal | null): Promise<boolean> {
  if (principal === null) return false;
  return hasPermission(principal, "admin:danger", "default") || (await context.voice?.runs(principal.userId)) === true;
}

const notTheirs = (): Response => jsonError(409, "NOT_ON_AIR", "Only the DJ on air can do this");

function deskRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const limit = moduleRateLimit(manifest.id, settings, "desk");
  const audit = (what: string) => () => ({ action: "module.change", target: `Call-ins: ${what}` }) as const;
  return [
    defineRoute({
      method: "GET",
      path: `${PREFIX}/desk`,
      ...dj,
      rateLimit: limit,
      inputSchema: z.object({}),
      handler: async ({ principal }) => {
        const { deskPollSeconds } = await context.readSettings(settings);
        // Callers' names are for whoever handles them.
        if (!(await onDesk(context, principal))) return ok({ live: false, open: false, callers: [], deskPollSeconds });
        const live = (((await context.voice?.show()) ?? null)?.providerId ?? null) !== null;
        const open = await takingCalls(context);
        const present = await currentCallers(context, Date.now());
        // A page that was changed, or that connected again, could be sending: the desk's own polling asks again.
        for (const caller of present) if (caller.muted && caller.status === "air") await setRoomMute(context, caller.id, true);
        const callers = present.map(({ id: callerId, name, status, muted }) => ({ id: callerId, name, status, muted }));
        return ok({ live, open, callers, deskPollSeconds });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/take`,
      ...dj,
      rateLimit: limit,
      inputSchema: z.object({ open: z.boolean() }),
      audit: ({ input }) => audit(input.open ? "started taking calls" : "stopped taking calls")(),
      handler: async ({ input, principal }) => {
        if (!(await onDesk(context, principal))) return notTheirs();
        const show = (await context.voice?.show()) ?? null;
        if (input.open && (show === null || show.providerId === null)) return refused();
        await setDeskShow(context.database, input.open && show !== null ? show.id : null);
        // Switching off sends the waiting away; a call already on air goes on until it is ended.
        if (!input.open) for (const caller of await currentCallers(context, Date.now())) if (caller.status === "waiting") await endCall(context, caller.id);
        return ok();
      },
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/air`,
      ...dj,
      rateLimit: limit,
      inputSchema: z.object({ id }),
      audit: audit("put a caller on air"),
      handler: async ({ input, principal }) => {
        if (!(await onDesk(context, principal))) return notTheirs();
        const { maxOnAir } = await context.readSettings(settings);
        const callers = await currentCallers(context, Date.now());
        if (callers.filter((caller) => caller.status === "air").length >= maxOnAir) return jsonError(409, "CONFLICT", "No free place on air");
        return (await airCaller(context.database, input.id, Date.now())) ? ok() : gone();
      },
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/mute`,
      ...dj,
      rateLimit: limit,
      inputSchema: z.object({ id, muted: z.boolean() }),
      handler: async ({ input, principal }) => {
        if (!(await onDesk(context, principal))) return notTheirs();
        if (!(await muteCaller(context.database, input.id, input.muted))) return gone();
        await setRoomMute(context, input.id, input.muted);
        // Unmuted, their page joins again. A provider may have cancelled the join it was given before.
        if (!input.muted) await forgetJoin(context.database, input.id);
        return ok();
      },
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/end`,
      ...dj,
      rateLimit: limit,
      inputSchema: z.object({ id }),
      audit: audit("ended a call"),
      handler: async ({ input, principal }) => {
        if (!(await onDesk(context, principal))) return notTheirs();
        const caller = await findCaller(context.database, input.id);
        if (caller === null || caller.status === "ended") return gone();
        await endCall(context, caller.id);
        return ok();
      },
    }),
  ];
}

export const callInsServerModule: ServerModule = {
  manifest,
  // A caller hears the show in the voice room, so whoever may not listen may not call either.
  listeningPaths: [`${PREFIX}/ask`, `${PREFIX}/join`],
  settings,
  migrations: CALL_MIGRATIONS,
  routes: <TBindings>(context: ModuleContext) => [openRoute<TBindings>(context), askRoute<TBindings>(context), ...callerRoutes<TBindings>(context), ...deskRoutes<TBindings>(context)],
};

export default callInsServerModule;
