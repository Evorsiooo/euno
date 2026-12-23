/**
 * What an AI app calls by itself to connect: the two description documents (RFC 9728, RFC 8414), dynamic client
 * registration (RFC 7591), the token endpoint with PKCE, and revocation (RFC 7009). MCP authorization spec
 * 2026-07-28, read 2026-12-23. Apps here are public clients: there is no client secret.
 */
import { z } from "zod";
import { defineRoute, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext } from "../../serverTypes";
import { mcpManifest as manifest } from "../manifest";
import { SCOPES } from "../scopes";
import { allowedRedirect } from "./client";
import { challengeOf, hashOf, noStore, oauthError, originOf, randomToken, stillAllowed } from "./common";
import { mcpSettings } from "./settings";
import * as store from "./store";

export const OUTSIDE_METADATA = ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"] as const;

async function description(context: ModuleContext, request: Request, path: string): Promise<Response> {
  const origin = await originOf(context, request);
  if (path !== "/.well-known/oauth-authorization-server") {
    return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: SCOPES, bearer_methods_supported: ["header"] });
  }
  const api = `${origin}${manifest.apiPrefix}`;
  return Response.json({
    issuer: origin,
    authorization_endpoint: `${origin}/connect-ai`,
    token_endpoint: `${api}/token`,
    registration_endpoint: `${api}/register`,
    revocation_endpoint: `${api}/revoke`,
    scopes_supported: SCOPES,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
}

const registration = z.object({ redirect_uris: z.array(z.string().max(500)).min(1).max(20), client_name: z.string().max(200).optional() });

async function register(context: ModuleContext, input: z.infer<typeof registration>): Promise<Response> {
  if (!input.redirect_uris.every(allowedRedirect)) return oauthError("invalid_redirect_uri");
  const { maxRegistered } = await context.readSettings(mcpSettings);
  const name = input.client_name?.trim().slice(0, 100) || "An app with no name";
  const client = { id: crypto.randomUUID(), name, redirectUris: input.redirect_uris };
  await store.addClient(context.database, client, maxRegistered, Date.now());
  return Response.json(
    { client_id: client.id, client_name: name, redirect_uris: client.redirectUris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" },
    { status: 201, ...noStore },
  );
}

/** What a code stands for, from the moment the person pressed Allow. */
export interface Approval {
  readonly clientId: string;
  readonly clientName: string;
  readonly redirectUri: string;
  readonly challenge: string;
  readonly scopes: readonly (typeof SCOPES)[number][];
  readonly passwordStamp: string;
}

const tokenRequest = z.object({
  grant_type: z.string().max(100),
  client_id: z.string().max(500),
  code: z.string().max(200).optional(),
  code_verifier: z.string().min(43).max(128).optional(),
  redirect_uri: z.string().max(500).optional(),
  refresh_token: z.string().max(200).optional(),
});
type TokenRequest = z.infer<typeof tokenRequest>;

async function newTokens(context: ModuleContext) {
  const { accessMinutes, refreshDays } = await context.readSettings(mcpSettings);
  const now = Date.now();
  const access = randomToken();
  const refresh = randomToken();
  const hashes = { access: await hashOf(access), accessExpiresAt: now + accessMinutes * 60_000, refresh: await hashOf(refresh), refreshExpiresAt: now + refreshDays * 86_400_000 };
  const answer = (scopes: readonly string[]): Response =>
    Response.json({ access_token: access, token_type: "Bearer", expires_in: accessMinutes * 60, refresh_token: refresh, scope: scopes.join(" ") }, noStore);
  return { hashes, answer, now };
}

async function fromCode(context: ModuleContext, input: TokenRequest): Promise<Response> {
  if (input.code === undefined || input.code_verifier === undefined) return oauthError("invalid_request");
  const code = await store.takeCode<Approval>(context.database, await hashOf(input.code), "connect", Date.now());
  const approval = code?.data;
  if (code === null || approval === undefined || approval.clientId !== input.client_id || approval.redirectUri !== input.redirect_uri) return oauthError("invalid_grant");
  if ((await challengeOf(input.code_verifier)) !== approval.challenge) return oauthError("invalid_grant");
  const { maxConnections } = await context.readSettings(mcpSettings);
  const { hashes, answer, now } = await newTokens(context);
  const grant = { id: crypto.randomUUID(), userId: code.userId, clientId: approval.clientId, clientName: approval.clientName, scopes: approval.scopes, passwordStamp: approval.passwordStamp, createdAtUtcMs: now };
  await store.addGrant(context.database, grant, hashes, maxConnections);
  return answer(approval.scopes);
}

async function renew(context: ModuleContext, input: TokenRequest): Promise<Response> {
  if (input.refresh_token === undefined) return oauthError("invalid_request");
  const { hashes, answer, now } = await newTokens(context);
  const grant = await store.renewGrant(context.database, input.client_id, await hashOf(input.refresh_token), hashes, now);
  return grant === null || !(await stillAllowed(context, grant)) ? oauthError("invalid_grant") : answer(grant.scopes);
}

export function oauthRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const signIn = moduleRateLimit(manifest.id, mcpSettings, "signIn");
  const open = { auth: { mode: "public" }, authorize: () => true } as const;
  return [
    ...OUTSIDE_METADATA.map((path): RegisteredRoute<TBindings> =>
      defineRoute({
        ...open,
        method: "GET",
        path,
        rateLimit: signIn,
        inputSchema: z.object({}),
        handler: ({ request }) => description(context, request, path),
      }),
    ),
    defineRoute({
      ...open,
      method: "POST",
      path: `${manifest.apiPrefix}/register`,
      rateLimit: moduleRateLimit(manifest.id, mcpSettings, "register"),
      inputSchema: registration,
      handler: ({ input }) => register(context, input),
    }),
    defineRoute({
      ...open,
      method: "POST",
      path: `${manifest.apiPrefix}/token`,
      form: true,
      rateLimit: signIn,
      inputSchema: tokenRequest,
      handler: ({ input }) => {
        if (input.grant_type === "authorization_code") return fromCode(context, input);
        return input.grant_type === "refresh_token" ? renew(context, input) : oauthError("unsupported_grant_type");
      },
    }),
    defineRoute({
      ...open,
      method: "POST",
      path: `${manifest.apiPrefix}/revoke`,
      form: true,
      rateLimit: signIn,
      inputSchema: z.object({ token: z.string().max(200) }),
      handler: async ({ input }) => {
        await store.dropByToken(context.database, await hashOf(input.token));
        return new Response(null, { status: 200 });
      },
    }),
  ];
}
