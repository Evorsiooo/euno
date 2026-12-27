import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedRedirect, fromDocument, knownClient, redirectMatches, type Fetcher } from "../../modules/mcp/server/client";
import { mcpSettings } from "../../modules/mcp/server/settings";
import type { Database } from "../../platform/contracts";
import { challengeOf } from "../../modules/mcp/server/common";
import { shownReturn } from "../../modules/mcp/server/consent";
import { isServerPath } from "../../core/net/serverPath";
import { closedToModules } from "../../worker/moduleApi";
import { station } from "./support";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const REDIRECT = "http://127.0.0.1:4000/callback";
const VERIFIER = "v".repeat(50);
const PREFIX = "/api/modules/mcp";

type Rpc = { readonly result?: Record<string, unknown>; readonly error?: { readonly code: number } };

async function setup() {
  const s = await station();
  const registered = await (await s.call(`${PREFIX}/register`, { method: "POST", body: { client_name: "Test app", redirect_uris: [REDIRECT] } })).json<{ client_id: string }>();
  const asked = async () => ({
    client_id: registered.client_id,
    redirect_uri: REDIRECT,
    response_type: "code",
    code_challenge: await challengeOf(VERIFIER),
    code_challenge_method: "S256",
    state: "xyz",
  });
  const allow = async (as: string) => {
    const response = await s.call(`${PREFIX}/answer`, { method: "POST", as, body: { request: await asked(), allow: true } });
    return new URL((await response.json<{ redirect: string }>()).redirect);
  };
  const exchange = (fields: Record<string, string>) => s.call(`${PREFIX}/token`, { method: "POST", body: new URLSearchParams({ client_id: registered.client_id, ...fields }) });
  const connect = async (as = "admin") => {
    const code = (await allow(as)).searchParams.get("code")!;
    return (await exchange({ grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: REDIRECT })).json<{ access_token: string; refresh_token: string }>();
  };
  const rpc = (token: string, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
    s.call("/mcp", { method: "POST", body: { jsonrpc: "2.0", id: 1, method, params }, headers: { authorization: `Bearer ${token}`, ...headers } });
  const tool = async (token: string, name: string, args: Record<string, unknown> = {}) => {
    const { result } = await (await rpc(token, "tools/call", { name, arguments: args })).json<Rpc>();
    return { failed: result?.["isError"] as boolean, text: (result?.["content"] as { text: string }[])[0]!.text };
  };
  const names = async (token: string) => ((await (await rpc(token, "tools/list")).json<Rpc>()).result?.["tools"] as { name: string }[]).map((each) => each.name);
  return { ...s, asked, allow, exchange, connect, rpc, tool, names, clientId: registered.client_id };
}

describe("return addresses", () => {
  it("allow https, this machine and an app's own scheme, nothing that runs in the browser", () => {
    for (const ok of ["https://app.example/cb", "http://localhost:1/cb", "cursor://callback"]) expect(allowedRedirect(ok)).toBe(true);
    for (const bad of ["http://app.example/cb", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "https://app.example/cb#x", "nonsense"]) expect(allowedRedirect(bad)).toBe(false);
  });

  it("match exactly, except the port on this machine", () => {
    expect(redirectMatches([REDIRECT], "http://127.0.0.1:5999/callback")).toBe(true);
    expect(redirectMatches([REDIRECT], "http://127.0.0.1:4000/other")).toBe(false);
    expect(redirectMatches(["https://app.example/cb"], "https://app.example:444/cb")).toBe(false);
  });

  it("take a description only from the address it names", () => {
    const id = "https://app.example/client.json";
    expect(fromDocument(id, { client_id: id, client_name: "A", redirect_uris: [REDIRECT] })?.name).toBe("A");
    expect(fromDocument(id, { client_id: "https://other.example/c.json", client_name: "A", redirect_uris: [REDIRECT] })).toBeNull();
  });
});

describe("reading an app's description from its address", () => {
  const id = "https://app.example/client.json";
  const rules = { ...mcpSettings.defaults, fetchMaxBytes: 1_000 };
  const answering = (name: string) => vi.fn(async () => Response.json({ client_id: id, client_name: name, redirect_uris: [REDIRECT] }));
  const read = (address: string, fetcher: Fetcher) => knownClient({ query: async () => ({ rows: [] }) } as unknown as Database, address, rules, fetcher);

  it("stops at the size limit and does not follow a redirect", async () => {
    expect(await read(id, answering("A"))).not.toBeNull();
    expect(await read(id, answering("x".repeat(2_000)))).toBeNull();
    const redirected = vi.fn(async (_url: string, init: RequestInit) => new Response(null, { status: init.redirect === "manual" ? 302 : 200 }));
    expect(await read(id, redirected)).toBeNull();
  });

  it("asks no private address", async () => {
    const fetcher = answering("A");
    for (const address of ["https://127.0.0.1/a", "https://10.0.0.1/a", "https://169.254.169.254/a", "https://[::1]/a", "https://localhost/a"]) expect(await read(address, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("connecting an AI app", () => {
  it("says where to connect, on the addresses the standards fix", async () => {
    const t = await setup();
    const first = await t.call("/mcp", { method: "POST", body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(first.status).toBe(401);
    expect(first.headers.get("www-authenticate")).toContain("https://euno.test/.well-known/oauth-protected-resource/mcp");
    const resource = await (await t.call("/.well-known/oauth-protected-resource/mcp")).json<{ resource: string; authorization_servers: string[] }>();
    expect(resource).toMatchObject({ resource: "https://euno.test/mcp", authorization_servers: ["https://euno.test"] });
    const server = await (await t.call("/.well-known/oauth-authorization-server")).json<Record<string, unknown>>();
    expect(server).toMatchObject({ issuer: "https://euno.test", code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true });
    expect((await t.call("/mcp", { method: "GET" })).status).toBe(405);
    expect(["/mcp", "/.well-known/oauth-authorization-server", "/connect-ai"].map(isServerPath)).toEqual([true, true, false]);
  });

  it("gives tokens once per code, to whoever holds the verifier", async () => {
    const t = await setup();
    const back = await t.allow("admin");
    expect(back.searchParams.get("state")).toBe("xyz");
    expect(back.searchParams.get("iss")).toBe("https://euno.test");
    const fields = { grant_type: "authorization_code", code: back.searchParams.get("code")!, code_verifier: VERIFIER, redirect_uri: REDIRECT };
    expect((await t.exchange(fields)).status).toBe(200);
    expect((await t.exchange(fields)).status).toBe(400);
    const again = (await t.allow("admin")).searchParams.get("code")!;
    expect((await t.exchange({ ...fields, code: again, code_verifier: "w".repeat(50) })).status).toBe(400);
  });

  it("renews once per renewal token and drops the connection when one is used twice", async () => {
    const t = await setup();
    const first = await t.connect();
    const renew = () => t.exchange({ grant_type: "refresh_token", refresh_token: first.refresh_token });
    const second = await (await renew()).json<{ access_token: string }>();
    expect((await t.rpc(second.access_token, "ping")).status).toBe(200);
    expect((await renew()).status).toBe(400);
    expect((await t.rpc(second.access_token, "ping")).status).toBe(401);
  });

  it("is for staff, never sends an answer to an unknown address, and takes Cancel", async () => {
    const t = await setup();
    const query = async (extra: Record<string, string> = {}) => new URLSearchParams({ ...(await t.asked()), ...extra }).toString();
    expect((await t.call(`${PREFIX}/request?${await query()}`)).status).toBe(401);
    expect((await t.call(`${PREFIX}/request?${await query()}`, { as: "listener" })).status).toBe(403);
    expect((await t.call(`${PREFIX}/request?${await query({ redirect_uri: "https://evil.example/cb" })}`, { as: "admin" })).status).toBe(400);
    expect((await t.call(`${PREFIX}/request?${await query({ resource: "https://other.example/mcp" })}`, { as: "admin" })).status).toBe(400);
    const seen = await (await t.call(`${PREFIX}/request?${await query({ scope: "radio:read" })}`, { as: "dj" })).json<{ app: string }>();
    expect(seen).toMatchObject({ app: "Test app" });
    const no = await (await t.call(`${PREFIX}/answer`, { method: "POST", as: "admin", body: { request: await t.asked(), allow: false } })).json<{ redirect: string }>();
    expect(new URL(no.redirect).searchParams.get("error")).toBe("access_denied");
  });
});

describe("the tools", () => {
  it("speak both the current protocol and the one with a handshake", async () => {
    const t = await setup();
    const { access_token: token } = await t.connect();
    const meta = { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } };
    const headers = { "mcp-protocol-version": "2026-07-28", "mcp-method": "server/discover" };
    const found = await (await t.rpc(token, "server/discover", meta, headers)).json<Rpc>();
    expect(found.result?.["supportedVersions"]).toContain("2026-07-28");
    const mismatch = await t.rpc(token, "server/discover", meta, { ...headers, "mcp-method": "tools/list" });
    expect([mismatch.status, (await mismatch.json<Rpc>()).error?.code]).toEqual([400, -32_020]);
    const unknown = await t.rpc(token, "nothing/here", meta, { ...headers, "mcp-method": "nothing/here" });
    expect(unknown.status).toBe(404);
    const hello = await (await t.rpc(token, "initialize", { protocolVersion: "2025-11-25" })).json<Rpc>();
    expect(hello.result?.["protocolVersion"]).toBe("2025-11-25");
    const notified = await t.call("/mcp", { method: "POST", body: { jsonrpc: "2.0", method: "notifications/initialized" }, headers: { authorization: `Bearer ${token}` } });
    expect(notified.status).toBe(202);
    expect((await t.rpc(token, "ping", {}, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("are what the account's role allows now, of what is switched on", async () => {
    const t = await setup();
    const dj = await t.connect("dj");
    const djTools = await t.names(dj.access_token);
    expect(djTools).toEqual(expect.arrayContaining(["now_playing", "queue_song", "search_songs", "change_queue", "list_callers"]));
    expect(djTools).not.toContain("delete_songs");
    expect(djTools).not.toContain("list_reports");
    const asked = await (await t.rpc(dj.access_token, "tools/call", { name: "delete_songs", arguments: { ids: [] } })).json<Rpc>();
    expect(asked.error?.code).toBe(-32_602);
    const id = await t.addTrack(3);
    expect((await t.tool(dj.access_token, "search_songs", { search: "Song" })).text).toContain(id);

    const admin = await t.connect();
    expect(await t.names(admin.access_token)).toEqual(expect.arrayContaining(["delete_songs", "list_reports"]));
    await t.services.settings.save("modules", { enabled: ["mcp"] });
    expect(await t.names(admin.access_token)).not.toContain("list_reports");
    await t.db.execute("UPDATE users SET role = 'listener' WHERE id = 'admin'");
    expect(await t.names(admin.access_token)).not.toContain("delete_songs");
    await t.db.execute("DELETE FROM users WHERE id = 'admin'");
    expect((await t.rpc(admin.access_token, "tools/list")).status).toBe(401);
  });

  it("run the modules' own routes and name what is blocked", async () => {
    const t = await setup();
    const { access_token: token } = await t.connect();
    for (const name of ["who_am_i", "live_queue", "list_replays", "read_chat", "list_callers", "list_requests", "list_reports", "list_claims", "list_upload_keys", "list_webhooks", "listeners_now", "list_connected_apps", "list_trash", "storage_status", "setup_steps", "play_history"]) {
      const answered = await t.tool(token, name);
      // Without a clock or storage behind them some answer "did not work"; none is refused.
      expect(answered.text, name).not.toMatch(/Not allowed|not accepted|Not found/);
    }
    expect((await t.tool(token, "say_in_chat", { text: "Hello" })).failed).toBe(false);
    expect((await t.tool(token, "change_queue", { action: "skip" })).text).toContain("live show");
    expect((await t.tool(token, "change_queue", { action: "remove" })).failed).toBe(true);
    expect((await t.tool(token, "screen_link", { screen: "upload_songs" })).text).toContain("https://euno.test/admin/library");
  });

  it("keep sign-in and security changes for the screen", async () => {
    const t = await setup();
    const { access_token: token } = await t.connect();
    for (const group of ["security", "accounts", "rateLimits"]) {
      const { settings } = JSON.parse((await t.tool(token, "get_settings", { group })).text) as { settings: Record<string, unknown> };
      expect((await t.tool(token, "save_settings", { group, values: settings })).failed, group).toBe(true);
    }
    expect((await t.tool(token, "add_webhook", { url: "https://example.com/hook", kind: "json", events: ["track.changed"] })).failed).toBe(true);
    for (const [method, path] of [["POST", "/api/admin/users"], ["POST", "/api/auth/change-password"], ["POST", "/api/modules/importers/keys"], ["POST", "/api/modules/mcp/answer"], ["POST", "/api/admin/trash/delete"], ["GET", "/api/admin/backups"]] as const) {
      expect(closedToModules(method, path), path).toBe(true);
    }
    expect(closedToModules("POST", "/api/admin/trash/restore")).toBe(false);
  });

  it("check their arguments, change the station through its own routes and note it as made by AI", async () => {
    const t = await setup();
    const { access_token: token } = await t.connect();
    const id = await t.addTrack(1);
    expect((await t.tool(token, "search_songs", { search: "Song" })).text).toContain(id);
    expect((await t.tool(token, "delete_songs", { ids: ["nope"] })).failed).toBe(true);
    const made = await t.tool(token, "save_playlist", { name: "Mornings", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true });
    expect(made.failed).toBe(false);
    const log = await (await t.call("/api/admin/audit", { as: "admin" })).json<{ entries: { actorKind: string; action: string }[] }>();
    expect(log.entries).toContainEqual(expect.objectContaining({ action: "playlist.save", actorKind: "ai" }));
    expect((await t.tool(token, "check_radio")).text).toContain("nowPlaying");
    expect((await t.tool(token, "get_settings", { group: "audit" })).text).toContain("retentionDays");
    expect((await t.tool(token, "save_settings", { group: "http", values: {} })).failed).toBe(true);
    expect((await t.tool(token, "queue_song", { trackId: id })).failed).toBeDefined();
  });

  it("hand out a picture link that only its person can use, once", async () => {
    const t = await setup();
    const { access_token: token } = await t.connect();
    const id = await t.addTrack(2);
    const { link } = JSON.parse((await t.tool(token, "ask_for_image", { ownerKind: "track_cover", ownerId: id })).text) as { link: string };
    const code = new URL(link).searchParams.get("picture")!;
    expect((await t.call(`${PREFIX}/picture?code=${code}`, { as: "dj" })).status).toBe(404);
    expect(await (await t.call(`${PREFIX}/picture?code=${code}`, { as: "admin" })).json()).toMatchObject({ ownerKind: "track_cover", name: "Artist 2 - Song 2" });
    expect((await t.call(`${PREFIX}/picture-used`, { method: "POST", as: "admin", body: { code } })).status).toBe(200);
    expect((await t.call(`${PREFIX}/picture?code=${code}`, { as: "admin" })).status).toBe(404);
  });

  it("can be disconnected, by their person or an admin", async () => {
    const t = await setup();
    const { access_token: token } = await t.connect("dj");
    const list = async (as: string) => (await (await t.call(`${PREFIX}/connections`, { as })).json<{ connections: { id: string; who: string }[] }>()).connections;
    expect(await list("other")).toHaveLength(0);
    const [entry] = await list("admin");
    expect(entry?.who).toBeTruthy();
    expect((await t.call(`${PREFIX}/disconnect`, { method: "POST", as: "other", body: { id: entry!.id } })).status).toBe(404);
    expect((await t.call(`${PREFIX}/disconnect`, { method: "POST", as: "admin", body: { id: entry!.id } })).status).toBe(200);
    expect((await t.rpc(token, "ping")).status).toBe(401);
  });
});

describe("after the review", () => {
  it("writes connecting and disconnecting in the Audit log, as done by the person", async () => {
    const t = await setup();
    await t.connect("admin");
    const list = await (await t.call(`${PREFIX}/connections`, { as: "admin" })).json<{ connections: { id: string; mine: boolean }[] }>();
    expect(list.connections[0]?.mine).toBe(true);
    await t.call(`${PREFIX}/disconnect`, { method: "POST", as: "admin", body: { id: list.connections[0]!.id } });
    const log = await (await t.call("/api/admin/audit", { as: "admin" })).json<{ entries: { actorKind: string; action: string; target: string }[] }>();
    expect(log.entries).toContainEqual(expect.objectContaining({ action: "ai.app_connected", actorKind: "user", target: "Test app" }));
    expect(log.entries).toContainEqual(expect.objectContaining({ action: "ai.app_disconnected", actorKind: "user", target: "Test app" }));
  });

  it("ends connections when the password changes", async () => {
    const t = await setup();
    const used = await t.connect("dj");
    const renewing = await t.connect("dj");
    await t.db.execute("UPDATE users SET password_hash = 'another' WHERE id = 'dj'");
    expect((await t.rpc(used.access_token, "ping")).status).toBe(401);
    expect((await t.exchange({ grant_type: "refresh_token", refresh_token: renewing.refresh_token })).status).toBe(400);
  });

  it("names the whole scheme of a return address that is not https or this computer", () => {
    expect(shownReturn("evil://claude.ai/cb")).toBe("evil://claude.ai");
    expect(shownReturn("cursor:callback")).toBe("cursor:");
    expect(shownReturn("https://claude.ai/cb")).toBe("claude.ai");
    expect(shownReturn("http://127.0.0.1:4000/cb")).toBe("127.0.0.1:4000");
  });

  it("leaves how long the Audit log is kept to the screen", async () => {
    const t = await setup();
    const { access_token: token } = await t.connect();
    expect((await t.tool(token, "save_settings", { group: "audit", values: { retentionDays: 1 } })).failed).toBe(true);
  });
});
