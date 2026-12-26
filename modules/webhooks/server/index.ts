import { z } from "zod";
import { privateHost } from "../../../core/net/privateHost";
import { hasPermission } from "../../../platform/contracts";
import { SETTINGS_GROUPS } from "../../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { EVENTS, messageFor } from "../events";
import { webhooksManifest as manifest } from "../manifest";
import { createChecker } from "./check";
import { send, type Fetcher } from "./send";
import { webhooksSettings } from "./settings";
import * as store from "./store";

const noStore = { headers: { "cache-control": "no-store" } };
const id = z.string().min(1).max(64);
const events = z.array(z.enum(EVENTS)).min(1).max(EVENTS.length);
/** A public `https` address. This stops addresses written as private ones; a name is looked up when it is called (hosts/node/publicFetch.ts). */
const url = z.string().max(500).refine((value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !privateHost(parsed.hostname) && parsed.username === "" && parsed.password === "";
  } catch {
    return false;
  }
});

/** The address is a secret for Discord (it holds the token), so only enough is shown to tell two apart. */
export const masked = (address: string): string => (address === "" ? "(cannot be read any more: remove it and add it again)" : `${new URL(address).origin}/…${address.slice(-4)}`);

const randomSecret = (): string => [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const shown = (address: store.Address) => ({
  id: address.id,
  address: masked(address.url),
  kind: address.kind,
  events: address.events,
  lastOk: address.lastOk,
  lastStatus: address.lastStatus,
  lastAtUtcMs: address.lastAtUtcMs,
});

function routes<TBindings>(context: ModuleContext, fetcher: Fetcher): readonly RegisteredRoute<TBindings>[] {
  const path = `${manifest.apiPrefix}/addresses` as const;
  const rateLimit = moduleRateLimit(manifest.id, webhooksSettings, "staff");
  const admin = {
    auth: { mode: "required" },
    authorize: ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "admin:danger"),
  } as const;
  const audit = () => ({ action: "module.change", target: "webhooks" }) as const;
  return [
    defineRoute({
      ...admin,
      method: "GET",
      path,
      rateLimit,
      inputSchema: z.object({}),
      handler: async () => {
        const [list, signals] = await Promise.all([store.addresses(context.database, context.vault), context.signals()]);
        return Response.json({ ok: true, addresses: list.map(shown), milestones: signals.audience !== undefined }, noStore);
      },
    }),
    defineRoute({
      ...admin,
      method: "POST",
      path,
      rateLimit,
      inputSchema: z.object({ url, kind: z.enum(["discord", "json"]), events }),
      audit,
      handler: async ({ input }) => {
        const { maxAddresses } = await context.readSettings(webhooksSettings);
        const secret = randomSecret();
        const sealed = { url: await context.vault.seal(input.url), secret: await context.vault.seal(secret) };
        const added = await store.addAddress(context.database, { id: crypto.randomUUID(), ...input, ...sealed }, maxAddresses, Date.now());
        if (!added) return jsonError(409, "LIMIT_REACHED", "No more can be added");
        // The signing secret is shown this once. Discord does not use one.
        return Response.json({ ok: true, ...(input.kind === "json" ? { secret } : {}) }, noStore);
      },
    }),
    defineRoute({
      ...admin,
      method: "PUT",
      path,
      rateLimit,
      inputSchema: z.object({ id, events }),
      audit,
      handler: async ({ input }) => {
        await store.setEvents(context.database, input.id, input.events);
        return Response.json({ ok: true });
      },
    }),
    defineRoute({
      ...admin,
      method: "POST",
      path: `${path}/remove`,
      rateLimit,
      inputSchema: z.object({ id }),
      audit,
      handler: async ({ input }) => {
        await store.removeAddress(context.database, input.id);
        return Response.json({ ok: true });
      },
    }),
    defineRoute({
      ...admin,
      method: "POST",
      path: `${path}/test`,
      rateLimit: moduleRateLimit(manifest.id, webhooksSettings, "test"),
      inputSchema: z.object({ id }),
      handler: async ({ input }) => {
        const address = (await store.addresses(context.database, context.vault)).find((each) => each.id === input.id);
        if (address === undefined || address.url === "") return jsonError(404, "NOT_FOUND", "Not found");
        const [{ timeoutSeconds }, { name }] = await Promise.all([context.readSettings(webhooksSettings), context.readSettings(SETTINGS_GROUPS.station)]);
        const now = Date.now();
        const event = address.events[0] ?? "track.changed";
        const body = messageFor(address.kind, { event, data: { title: "Test song", artist: "Test artist", listeners: 10 } }, { id: crypto.randomUUID(), station: name, atUtcMs: now, test: true });
        const sent = await send(fetcher, address, event, body, timeoutSeconds * 1_000, now);
        await store.noteResult(context.database, address.id, sent.ok, sent.status, now);
        return Response.json({ ok: true, delivered: sent.ok, status: sent.status }, noStore);
      },
    }),
  ];
}

/** `fetcher` only in a test; the app uses the host's way of calling a typed address. */
export function createWebhooksModule(fetcher?: Fetcher): ServerModule {
  return {
    manifest,
    settings: webhooksSettings,
    migrations: store.MIGRATIONS,
    routes: <TBindings>(context: ModuleContext) => routes<TBindings>(context, fetcher ?? context.fetchPublic),
    background: {
      // What listeners, DJs and admins already ask for while the station is in use.
      paths: ["/api/timeline", "/api/now-playing", "/api/studio/", "/api/admin/"],
      create: (context) => createChecker(context, fetcher ?? context.fetchPublic),
    },
  };
}

export const webhooksServerModule = createWebhooksModule();

export default webhooksServerModule;
