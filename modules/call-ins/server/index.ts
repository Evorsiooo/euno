import { z } from "zod";
import { hasPermission, sha256Hex, type SessionPrincipal } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { callInsModuleManifest as manifest } from "../manifest";
import { currentCallers, endCall, takingCalls } from "./calls";
import { callInsSettings as settings } from "./settings";
import { addCaller, airCaller, CALL_MIGRATIONS, findCaller, keepRoom, muteCaller, setDeskOpen, touchCaller, type Caller } from "./store";

const PREFIX = manifest.apiPrefix;
const id = z.string().uuid();
/** A caller proves who they are with the key they got when they asked. */
const own = z.object({ id, key: id });

const ok = (body: object = {}) => Response.json({ ok: true, ...body }, { headers: { "cache-control": "no-store" } });
const gone = () => jsonError(404, "NOT_FOUND", "Not found");
const refused = () => jsonError(409, "CONFLICT", "Calls are not being taken");

/** The caller behind an id and key, or null. Rows of people who left are not revived. */
async function callerOf(context: ModuleContext, input: { id: string; key: string }, now: number): Promise<Caller | null> {
  const { goneSeconds } = await context.readSettings(settings);
  const caller = await findCaller(context.database, input.id);
  if (caller === null || caller.keyHash !== (await sha256Hex(input.key))) return null;
  return now - caller.seenMs > goneSeconds * 1_000 ? null : caller;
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
      const { openPollSeconds, cacheSeconds } = await context.readSettings(settings);
      const cache = cacheSeconds === 0 ? "no-store" : `public, max-age=${cacheSeconds}`;
      return Response.json({ ok: true, open: await takingCalls(context), openPollSeconds }, { headers: { "cache-control": cache } });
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
      if (!(await takingCalls(context))) return refused();
      const waiting = (await currentCallers(context, now)).filter((caller) => caller.status === "waiting");
      if (waiting.length >= values.maxWaiting) return refused();
      const caller = { id: crypto.randomUUID(), key: crypto.randomUUID() };
      await addCaller(context.database, { id: caller.id, keyHash: await sha256Hex(caller.key), name: input.name }, now - values.goneSeconds * 1_000, now);
      return ok({ ...caller, pollSeconds: values.callerPollSeconds });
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
        // Asked on their behalf too, so a call that is too long ends even with no Studio open.
        const still = (await currentCallers(context, now)).some((other) => other.id === caller.id);
        const providerId = caller.status === "air" && context.voice !== null ? await context.voice.liveProvider() : null;
        return ok({ status: still ? caller.status : "ended", muted: caller.muted, providerId });
      },
    }),
    defineRoute({
      ...shared,
      path: `${PREFIX}/join`,
      handler: async ({ input }) => {
        const caller = await callerOf(context, input, Date.now());
        if (caller === null || caller.status !== "air" || context.voice === null) return refused();
        const join = await context.voice.join(caller.id);
        if (join === null) return refused();
        await keepRoom(context.database, caller.id, { providerId: join.providerId, roomRef: join.roomRef, memberId: join.memberId ?? null });
        return ok({ join });
      },
    }),
    defineRoute({
      ...shared,
      path: `${PREFIX}/leave`,
      handler: async ({ input }) => {
        const caller = await callerOf(context, input, Date.now());
        if (caller !== null) await endCall(context, caller);
        return ok();
      },
    }),
  ];
}

const dj = {
  auth: { mode: "required" },
  authorize: ({ principal }: { principal: SessionPrincipal | null }) => hasPermission(principal, "studio:control", "default"),
} as const;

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
      handler: async () => {
        const { deskPollSeconds } = await context.readSettings(settings);
        const live = context.voice !== null && (await context.voice.liveProvider()) !== null;
        const open = await takingCalls(context);
        const callers = (await currentCallers(context, Date.now())).map(({ id: callerId, name, status, muted }) => ({ id: callerId, name, status, muted }));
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
      handler: async ({ input }) => {
        if (input.open && (context.voice === null || (await context.voice.liveProvider()) === null)) return refused();
        await setDeskOpen(context.database, input.open);
        // Switching off sends the waiting away; a call already on air goes on until it is ended.
        if (!input.open) for (const caller of await currentCallers(context, Date.now())) if (caller.status === "waiting") await endCall(context, caller);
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
      handler: async ({ input }) => {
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
      handler: async ({ input }) => ((await muteCaller(context.database, input.id, input.muted)) ? ok() : gone()),
    }),
    defineRoute({
      method: "POST",
      path: `${PREFIX}/end`,
      ...dj,
      rateLimit: limit,
      inputSchema: z.object({ id }),
      audit: audit("ended a call"),
      handler: async ({ input }) => {
        const caller = await findCaller(context.database, input.id);
        if (caller === null || caller.status === "ended") return gone();
        await endCall(context, caller);
        return ok();
      },
    }),
  ];
}

export const callInsServerModule: ServerModule = {
  manifest,
  settings,
  migrations: CALL_MIGRATIONS,
  routes: <TBindings>(context: ModuleContext) => [openRoute<TBindings>(context), askRoute<TBindings>(context), ...callerRoutes<TBindings>(context), ...deskRoutes<TBindings>(context)],
};
