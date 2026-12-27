/**
 * The `/mcp` endpoint: Streamable HTTP without sessions (MCP 2026-07-28), and the `initialize` handshake of the
 * revisions before it, which many apps still send (both read 2026-12-23). Every request is answered with one JSON
 * body; nothing is streamed and nothing is remembered between requests.
 */
import { z } from "zod";
import { defineRoute, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleActor, type ModuleContext } from "../../serverTypes";
import { mcpManifest as manifest } from "../manifest";
import { adminTools } from "./adminTools";
import { EVERY_RIGHT, hashOf, noStore, originOf, stillAllowed } from "./common";
import { libraryTools } from "./libraryTools";
import { liveTools } from "./liveTools";
import { moduleTools } from "./moduleTools";
import { mcpSettings } from "./settings";
import { stationTools } from "./stationTools";
import * as store from "./store";
import { done, type Tool, type ToolCall } from "./tools";

export const TOOLS: readonly Tool[] = [...stationTools, ...liveTools, ...libraryTools, ...adminTools, ...moduleTools];

const CURRENT = "2026-07-28";
const EARLIER = ["2025-11-25", "2025-06-18"];
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const SERVER = { name: "euno", version: manifest.version };
const INSTRUCTIONS = "You run a web radio station for the signed-in person. Read before you change anything, and ask before deleting or changing roles and settings.";

type Id = string | number | null;
type Params = Readonly<Record<string, unknown>>;

interface Message {
  readonly id?: Id;
  readonly method: string;
  readonly params: Params;
}

const reply = (id: Id, result: unknown): Response => Response.json({ jsonrpc: "2.0", id, result }, noStore);
const problem = (id: Id, code: number, message: string, status = 200, data?: unknown): Response =>
  Response.json({ jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } }, { status, ...noStore });

const isId = (id: unknown): id is Id | undefined => id === undefined || id === null || typeof id === "string" || typeof id === "number";

function messageOf(body: unknown): Message | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { jsonrpc, id, method, params } = body as Record<string, unknown>;
  if (jsonrpc !== "2.0" || typeof method !== "string" || !isId(id)) return null;
  return { ...(id === undefined ? {} : { id }), method, params: typeof params === "object" && params !== null ? (params as Params) : {} };
}

/** A header value may be base64 wrapped as `=?base64?…?=` when the plain text would not fit in one. */
function headerText(value: string | null): string | null {
  const wrapped = value === null ? null : /^=\?base64\?(.*)\?=$/.exec(value);
  if (wrapped === null) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(wrapped[1]!), (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

const versionIn = (params: Params): unknown => (params["_meta"] as Params | undefined)?.[VERSION_KEY];

/** The current revision repeats parts of the body in headers, and both must say the same. */
function headerProblem(request: Request, message: Message, id: Id): Response | null {
  const declared = versionIn(message.params);
  const header = request.headers.get("mcp-protocol-version");
  if (declared === undefined && header !== CURRENT) {
    return header === null || EARLIER.includes(header) ? null : unsupported(id, header);
  }
  if (declared !== header) return problem(id, -32_020, "Header mismatch", 400);
  if (declared !== CURRENT) return unsupported(id, header);
  const named = message.method === "tools/call" ? headerText(request.headers.get("mcp-name")) === message.params["name"] : true;
  return headerText(request.headers.get("mcp-method")) === message.method && named ? null : problem(id, -32_020, "Header mismatch", 400);
}

const unsupported = (id: Id, requested: string | null): Response => problem(id, -32_022, "Unsupported protocol version", 400, { supported: [CURRENT, ...EARLIER], requested });

/** The modules switched on now, as every visitor is told. */
async function modulesOn({ context, actor, bindings, origin }: ToolCall): Promise<readonly string[]> {
  const { body } = await context.app.call(bindings, actor, { method: "GET", origin, path: "/api/station-settings" });
  return (body as { settings?: { modules?: { enabled?: string[] } } } | null)?.settings?.modules?.enabled ?? [];
}

/** The tools of this connection: what the account's role allows now, of what is switched on. */
async function toolsFor(call: ToolCall): Promise<readonly Tool[]> {
  const account = await call.context.app.account(call.actor);
  if (account === null) return [];
  const on = await modulesOn(call);
  return TOOLS.filter((tool) => (tool.module === undefined || on.includes(tool.module)) && [tool.scope].flat().some((scope) => account.permissions.includes(scope)));
}

// Describing a schema costs CPU time a Worker has little of, so each tool is described once.
const described = new Map<string, object>();

function listed(tool: Tool): object {
  let entry = described.get(tool.name);
  if (entry === undefined) {
    const annotations = { readOnlyHint: tool.readOnly, destructiveHint: tool.destructive };
    described.set(tool.name, (entry = { name: tool.name, title: tool.title, description: tool.description, inputSchema: z.toJSONSchema(tool.input), annotations }));
  }
  return entry;
}

async function callTool(call: ToolCall, id: Id, params: Params): Promise<Response> {
  const tool = (await toolsFor(call)).find((entry) => entry.name === params["name"]);
  if (tool === undefined) return problem(id, -32_602, "Unknown tool");
  const args = tool.input.safeParse(params["arguments"] ?? {});
  const answer = args.success ? await tool.run(call, args.data) : { ...done(args.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)), failed: true };
  return reply(id, { resultType: "complete", content: [{ type: "text", text: answer.text }], isError: answer.failed });
}

async function answer(call: ToolCall, { method, params }: Message, id: Id): Promise<Response> {
  const cache = { ttlMs: 60_000, cacheScope: "private" };
  switch (method) {
    case "server/discover":
      return reply(id, { resultType: "complete", supportedVersions: [CURRENT, ...EARLIER], capabilities: { tools: {} }, instructions: INSTRUCTIONS, _meta: { "io.modelcontextprotocol/serverInfo": SERVER }, ...cache });
    case "initialize": {
      const asked = params["protocolVersion"];
      const protocolVersion = typeof asked === "string" && EARLIER.includes(asked) ? asked : EARLIER[0];
      return reply(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: SERVER, instructions: INSTRUCTIONS });
    }
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { resultType: "complete", tools: (await toolsFor(call)).map(listed), ...cache });
    case "tools/call":
      return callTool(call, id, params);
    default:
      // The current revision answers an unknown method with 404.
      return problem(id, -32_601, "Method not found", versionIn(params) === undefined ? 200 : 404);
  }
}

/** 401 tells the app where to read how to connect (RFC 9728). */
const signInFirst = (origin: string, invalid: boolean): Response =>
  new Response(null, {
    status: 401,
    headers: { "www-authenticate": `Bearer ${invalid ? 'error="invalid_token", ' : ""}resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`, "cache-control": "no-store" },
  });

/** Whose connection the token is, or why there is none: no token at all, or one that no longer works. */
async function connectedAs(context: ModuleContext, request: Request): Promise<ModuleActor | "none" | "invalid"> {
  const token = /^Bearer (\S{1,200})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (token === undefined) return "none";
  const grant = await store.grantByAccess(context.database, await hashOf(token), Date.now());
  if (grant === null) return "invalid";
  const actor: ModuleActor = { userId: grant.userId, scopes: EVERY_RIGHT };
  // A deleted account or a new password ends its connections.
  return (await stillAllowed(context, grant)) && (await context.app.account(actor)) !== null ? actor : "invalid";
}

async function handle(context: ModuleContext, request: Request, body: unknown, bindings: unknown): Promise<Response> {
  const origin = await originOf(context, request);
  // A web page from somewhere else may not use a person's connection (MCP transport rules).
  const from = request.headers.get("origin");
  if (from !== null && from !== origin) return new Response(null, { status: 403 });
  const actor = await connectedAs(context, request);
  if (typeof actor !== "object") return signInFirst(origin, actor === "invalid");
  const message = messageOf(body);
  if (message === null) return problem(null, -32_600, "Invalid request", 400);
  const wrong = headerProblem(request, message, message.id ?? null);
  if (wrong !== null) return wrong;
  // A notification wants no answer.
  if (message.id === undefined) return new Response(null, { status: 202 });
  return answer({ context, actor, bindings, origin }, message, message.id);
}

export function protocolRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const open = { auth: { mode: "public" }, authorize: () => true, path: "/mcp", rateLimit: moduleRateLimit(manifest.id, mcpSettings, "calls") } as const;
  const notAllowed = () => new Response(null, { status: 405, headers: { allow: "POST" } });
  return [
    defineRoute({ ...open, method: "POST", inputSchema: z.unknown(), handler: ({ request, input, bindings }) => handle(context, request, input, bindings) }),
    defineRoute({ ...open, method: "GET", inputSchema: z.object({}), handler: notAllowed }),
    defineRoute({ ...open, method: "DELETE", inputSchema: z.object({}), handler: notAllowed }),
  ];
}
