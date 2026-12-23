/**
 * What the app's own screens call, signed in: the Allow screen, the list of connected apps with Disconnect, and the
 * page where a person adds a picture an AI app asked for.
 */
import { z } from "zod";
import { hasPermission, type SessionPrincipal } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext } from "../../serverTypes";
import { mcpManifest as manifest } from "../manifest";
import { SCOPE_LABELS, SCOPES } from "../scopes";
import { knownClient, redirectMatches, type Fetcher } from "./client";
import { hashOf, noStore, originOf, randomToken } from "./common";
import type { Approval } from "./oauth";
import { mcpSettings } from "./settings";
import * as store from "./store";

const asked = {
  client_id: z.string().min(1).max(500),
  redirect_uri: z.string().min(1).max(500),
  response_type: z.string().max(50),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.string().max(10),
  scope: z.string().max(500).optional(),
  state: z.string().max(1_000).optional(),
  resource: z.string().max(500).optional(),
};
const request = z.object(asked);
type Asked = z.infer<typeof request>;

/** Staff with an account here: a sign-in carried over from another site has no stored role to check later. */
const staff = ({ principal }: { principal: SessionPrincipal | null }): boolean => hasPermission(principal, "studio:control", "default") && !principal!.userId.startsWith("sso:");

const refused = () => jsonError(400, "INVALID_INPUT", "Invalid request parameters", noStore.headers);

/** The rights this account may hand over, out of those asked for (all of them when none is named). */
function offered(principal: SessionPrincipal, scope: string | undefined) {
  const wanted = (scope ?? "").split(" ").filter((entry) => entry !== "");
  return SCOPES.filter((entry) => principal.permissions.includes(entry) && (wanted.length === 0 || wanted.includes(entry)));
}

/** The app and its return address, or null when the request cannot be trusted enough even to send an answer back. */
async function checked(context: ModuleContext, req: Request, input: Asked, fetcher: Fetcher) {
  const origin = await originOf(context, req);
  if (input.response_type !== "code" || input.code_challenge_method !== "S256") return null;
  if (input.resource !== undefined && ![origin, `${origin}/mcp`].includes(input.resource.replace(/\/$/, ""))) return null;
  const client = await knownClient(context.database, input.client_id, await context.readSettings(mcpSettings), fetcher);
  if (client === null || !redirectMatches(client.redirectUris, input.redirect_uri)) return null;
  return { origin, client };
}

function back(input: Asked, origin: string, answer: Readonly<Record<string, string>>): string {
  const url = new URL(input.redirect_uri);
  for (const [name, value] of Object.entries({ ...answer, ...(input.state === undefined ? {} : { state: input.state }), iss: origin })) url.searchParams.set(name, value);
  return url.href;
}

/** What the Allow screen says the person goes back to. Only `https` and this computer are shown as a plain host. */
export function shownReturn(address: string): string {
  const url = new URL(address);
  const plain = url.protocol === "https:" || (url.protocol === "http:" && url.host !== "");
  if (plain) return url.host;
  return url.host === "" ? url.protocol : `${url.protocol}//${url.host}`;
}

/** An admin sees every connection; anyone else their own. */
async function connections(context: ModuleContext, principal: SessionPrincipal) {
  const all = await store.grants(context.database, Date.now());
  const visible = hasPermission(principal, "admin:danger") ? all : all.filter((grant) => grant.userId === principal.userId);
  const names = new Map<string, string | null>();
  for (const { userId } of visible) if (!names.has(userId)) names.set(userId, await context.describeUser(userId));
  return visible.map((grant) => ({ id: grant.id, app: grant.clientName, who: names.get(grant.userId) ?? null, mine: grant.userId === principal.userId, scopes: grant.scopes, createdAtUtcMs: grant.createdAtUtcMs }));
}

export function consentRoutes<TBindings>(context: ModuleContext, fetcher: Fetcher): readonly RegisteredRoute<TBindings>[] {
  const rateLimit = moduleRateLimit(manifest.id, mcpSettings, "staff");
  const own = { auth: { mode: "required" }, authorize: staff, rateLimit } as const;
  return [
    defineRoute({
      ...own,
      method: "GET",
      path: `${manifest.apiPrefix}/request`,
      inputSchema: request,
      handler: async ({ input, principal, request: req }) => {
        const found = await checked(context, req, input, fetcher);
        if (found === null) return refused();
        return Response.json({ ok: true, app: found.client.name, returnsTo: shownReturn(input.redirect_uri), scopes: offered(principal!, input.scope) }, noStore);
      },
    }),
    defineRoute({
      ...own,
      method: "POST",
      path: `${manifest.apiPrefix}/answer`,
      inputSchema: z.object({ request, allow: z.boolean(), scopes: z.array(z.enum(SCOPES)).max(SCOPES.length) }).strict(),
      handler: async ({ input, principal, request: req }) => {
        const found = await checked(context, req, input.request, fetcher);
        if (found === null) return refused();
        const scopes = offered(principal!, input.request.scope).filter((scope) => input.scopes.includes(scope));
        if (!input.allow || scopes.length === 0) return Response.json({ ok: true, redirect: back(input.request, found.origin, { error: "access_denied" }) }, noStore);
        const passwordStamp = await context.passwordStamp(principal!.userId);
        if (passwordStamp === null) return refused();
        const code = randomToken();
        const approval: Approval = { passwordStamp, clientId: found.client.id, clientName: found.client.name, redirectUri: input.request.redirect_uri, challenge: input.request.code_challenge, scopes };
        const { codeSeconds } = await context.readSettings(mcpSettings);
        const now = Date.now();
        await store.addCode(context.database, { hash: await hashOf(code), purpose: "connect", userId: principal!.userId, data: approval, expiresAt: now + codeSeconds * 1_000 }, now);
        const rights = scopes.map((scope) => SCOPE_LABELS[scope].toLowerCase()).join("; ");
        await context.app.record({ userId: principal!.userId, scopes }, { action: "ai.app_connected", target: `${found.client.name}, may ${rights}` }, "person");
        return Response.json({ ok: true, redirect: back(input.request, found.origin, { code }) }, noStore);
      },
    }),
    defineRoute({
      ...own,
      method: "GET",
      path: `${manifest.apiPrefix}/connections`,
      inputSchema: z.object({}),
      handler: async ({ principal, request: req }) => {
        const address = `${await originOf(context, req)}/mcp`;
        return Response.json({ ok: true, address, connections: await connections(context, principal!) }, noStore);
      },
    }),
    defineRoute({
      ...own,
      method: "POST",
      path: `${manifest.apiPrefix}/disconnect`,
      inputSchema: z.object({ id: z.string().min(1).max(64) }).strict(),
      handler: async ({ input, principal }) => {
        const grant = (await store.grants(context.database, Date.now())).find((entry) => entry.id === input.id);
        if (grant === undefined || (grant.userId !== principal!.userId && !hasPermission(principal, "admin:danger"))) return jsonError(404, "NOT_FOUND", "Not found");
        await store.dropGrant(context.database, grant.id);
        await context.app.record({ userId: principal!.userId, scopes: [] }, { action: "ai.app_disconnected", target: grant.clientName }, "person");
        return Response.json({ ok: true }, noStore);
      },
    }),
  ];
}
