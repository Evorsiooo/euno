import { afterEach, describe, expect, it, vi } from "vitest";
import { messageFor, milestonesOf } from "../../modules/webhooks/events";
import { check } from "../../modules/webhooks/server/check";
import { sign } from "../../modules/webhooks/server/send";
import { webhooksSettings } from "../../modules/webhooks/server/settings";
import { SERVER_MODULES } from "../../modules/server";
import { scopedContext } from "../../worker/moduleAccess";
import { moduleContext, vaultOf } from "../../worker/modules";
import { NOW, station } from "./support";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const about = { id: "1", station: "Test FM", atUtcMs: NOW };

describe("what a message says", () => {
  it("keeps titles from formatting, linking or pinging in Discord", () => {
    const body = JSON.parse(messageFor("discord", { event: "track.changed", data: { title: "@everyone [x](https://a.b) **y**", artist: "" } }, about)) as { content: string; allowed_mentions: unknown };
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).not.toContain("[x](");
    expect(body.content).toContain("\\*\\*y\\*\\*");
  });

  it("reads the admin's list of numbers", () => {
    expect(milestonesOf("50, 10 10,x, -1, 2.5")).toEqual([10, 50]);
  });
});

async function webhooks() {
  const sent: { url: string; init: RequestInit }[] = [];
  const answer = { status: 204, headers: {} as Record<string, string> };
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response(null, answer);
  });
  vi.stubGlobal("fetch", fetcher);
  const s = await station();
  const add = (body: Record<string, unknown>, as = "admin") =>
    s.call("/api/modules/webhooks/addresses", { method: "POST", as, body: { url: "https://hooks.example/x/secret-token", kind: "json", events: ["track.changed", "track.added"], ...body } });
  const full = moduleContext(s.services, SERVER_MODULES, undefined, { vault: vaultOf("euno-session-secret-0123456789abcdef") });
  const context = scopedContext(full, SERVER_MODULES.find((module) => module.manifest.id === "webhooks")!, SERVER_MODULES);
  const look = (rules: Partial<typeof webhooksSettings.defaults> = {}) => check(context, fetcher, { ...webhooksSettings.defaults, ...rules }, () => 0);
  const events = () => sent.map((each) => (JSON.parse(each.init.body as string) as { event: string }).event);
  const play = (at: number, title: string, jingle = 0) =>
    s.db.execute("INSERT INTO play_history (channel_id, started_at_utc_ms, track_id, title, artist, duration_ms, is_jingle) VALUES ('default', ?, 't', ?, 'A', 1000, ?)", [at, title, jingle]);
  return { ...s, add, look, sent, events, play, answer };
}

describe("webhooks", () => {
  it("say nothing about what was already there, then about each change, leaving jingles out", async () => {
    const t = await webhooks();
    await t.play(NOW - 10_000, "Before");
    await t.add({});
    await t.look();
    expect(t.sent).toHaveLength(0);
    await t.play(NOW - 5_000, "Jingle", 1);
    await t.look();
    expect(t.sent).toHaveLength(0);
    await t.play(NOW - 1_000, "After");
    await t.play(NOW + 60_000, "Not yet");
    await t.look();
    expect(t.events()).toEqual(["track.changed"]);
    expect(t.sent[0]!.init.body as string).toContain("After");
    vi.setSystemTime(NOW + 1_000);
    await t.addTrack(Date.now());
    await t.addTrack(Date.now() + 1, { jingle: true });
    await t.look();
    expect(t.events()).toEqual(["track.changed", "track.added"]);
  });

  it("leave out a song that is a jingle because of its playlist", async () => {
    const t = await webhooks();
    await t.add({});
    await t.look();
    vi.setSystemTime(NOW + 1_000);
    await t.addTrack(Date.now());
    await t.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES ('j', 'Idents', 'general', 1, 1, 1, 1)");
    await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) SELECT 'j', id, 0 FROM tracks");
    await t.look();
    expect(t.sent).toHaveLength(0);
  });

  it("sign messages for other services", async () => {
    const t = await webhooks();
    const { secret } = await (await t.add({})).json<{ secret: string }>();
    await t.play(NOW - 9_000, "One");
    await t.look();
    await t.play(NOW - 1_000, "Two");
    await t.look();
    const headers = t.sent[0]!.init.headers as Record<string, string>;
    expect(headers["x-euno-signature"]).toBe(`sha256=${await sign(secret, headers["x-euno-timestamp"]!, t.sent[0]!.init.body as string)}`);
    expect(t.sent[0]!.init.redirect).toBe("manual");
  });

  it("try a refused message again later, a limited number of times", async () => {
    const t = await webhooks();
    t.answer.status = 500;
    await t.add({});
    await t.play(NOW - 9_000, "One");
    await t.look();
    await t.play(NOW - 1_000, "Two");
    const rules = { maxAttempts: 3, retrySeconds: 60 };
    await t.look(rules);
    await t.look(rules);
    expect(t.sent).toHaveLength(1);
    vi.setSystemTime(NOW + 61_000);
    await t.look(rules);
    vi.setSystemTime(NOW + 182_000);
    await t.look(rules);
    vi.setSystemTime(NOW + 3_600_000);
    await t.look(rules);
    expect(t.sent).toHaveLength(3);
  });

  it("wait as long as the address asks", async () => {
    const t = await webhooks();
    t.answer.status = 429;
    t.answer.headers = { "retry-after": "600" };
    await t.add({});
    await t.play(NOW - 9_000, "One");
    await t.look({ staleSeconds: 3_600 });
    await t.play(NOW - 1_000, "Two");
    await t.look({ staleSeconds: 3_600 });
    vi.setSystemTime(NOW + 599_000);
    await t.look({ staleSeconds: 3_600 });
    expect(t.sent).toHaveLength(1);
    vi.setSystemTime(NOW + 601_000);
    await t.look({ staleSeconds: 3_600 });
    expect(t.sent).toHaveLength(2);
  });

  it("wait no longer between tries than the admin allows, and announce so many new songs at once", async () => {
    const t = await webhooks();
    t.answer.status = 429;
    t.answer.headers = { "retry-after": "86400" };
    await t.add({ events: ["track.added"] });
    await t.look();
    vi.setSystemTime(NOW + 1_000);
    for (let n = 1; n <= 3; n += 1) await t.addTrack(Date.now() + n - 10);
    const rules = { newSongsPerCheck: 1, maxRetryWaitMinutes: 5 };
    await t.look(rules);
    expect((await t.db.query("SELECT 1 FROM webhooks_outbox")).rows).toHaveLength(1);
    t.sent.length = 0;
    vi.setSystemTime(NOW + 1_000 + 5 * 60_000 + 1);
    await t.look({ ...rules, newSongsPerCheck: 1 });
    expect(t.sent.length).toBeGreaterThan(0);
  });

  it("run by themselves after a listener's request, not more often than set", async () => {
    const t = await webhooks();
    await t.add({ events: ["track.added"] });
    const listen = async () => {
      await t.call("/api/timeline");
      await vi.waitFor(async () => expect((await t.db.query("SELECT 1 FROM webhooks_state WHERE name = 'added'")).rows).toHaveLength(1));
    };
    await listen();
    vi.setSystemTime(NOW + 1_000);
    await t.addTrack(Date.now());
    vi.setSystemTime(NOW + 31_000);
    await t.call("/api/timeline");
    await vi.waitFor(() => expect(t.events()).toEqual(["track.added"]));
  });

  it("are for the admin only, take public https addresses only, and never show the address in full", async () => {
    const t = await webhooks();
    for (const url of ["http://hooks.example/x", "https://127.0.0.1/x", "https://localhost/x", "https://user:pw@hooks.example/x", "nonsense"]) {
      expect((await t.add({ url })).status, url).toBe(400);
    }
    expect((await t.add({}, "dj")).status).toBe(403);
    expect((await t.add({ kind: "discord" })).status).toBe(200);
    const list = await (await t.call("/api/modules/webhooks/addresses", { as: "admin" })).text();
    expect(list).toContain("https://hooks.example/…oken");
    expect(list).not.toContain("secret-token");
    await t.services.settings.write(webhooksSettings, { ...webhooksSettings.defaults, maxAddresses: 1 });
    expect((await t.add({})).status).toBe(409);
  });

  it("send a test message and remember how it went", async () => {
    const t = await webhooks();
    await t.add({});
    const { addresses } = await (await t.call("/api/modules/webhooks/addresses", { as: "admin" })).json<{ addresses: { id: string }[] }>();
    const result = await t.call("/api/modules/webhooks/addresses/test", { method: "POST", as: "admin", body: { id: addresses[0]!.id } });
    expect(await result.json()).toMatchObject({ delivered: true, status: 204 });
    expect(await (await t.call("/api/modules/webhooks/addresses", { as: "admin" })).json()).toMatchObject({ addresses: [{ lastOk: true }] });
  });

  it("keep the address and signing secret unreadable in the database, and say when a message is only a test", async () => {
    const t = await webhooks();
    const { secret } = await (await t.add({})).json<{ secret: string }>();
    const { rows } = await t.db.query<{ url: string; secret: string }>("SELECT url, secret FROM webhooks_addresses");
    expect(JSON.stringify(rows)).not.toContain("secret-token");
    expect(JSON.stringify(rows)).not.toContain(secret);
    const [{ id } = { id: "" }] = (await t.db.query<{ id: string }>("SELECT id FROM webhooks_addresses")).rows;
    await t.call("/api/modules/webhooks/addresses/test", { method: "POST", as: "admin", body: { id } });
    expect(t.sent[0]!.url).toBe("https://hooks.example/x/secret-token");
    expect(JSON.parse(t.sent[0]!.init.body as string)).toMatchObject({ test: true });
    const discord = messageFor("discord", { event: "show.started", data: {} }, { ...about, test: true });
    expect(discord).toContain("Test message, nothing happened");
  });

  it("send what is happening before new songs, only the newest song, and nothing stale", async () => {
    const t = await webhooks();
    await t.add({});
    await t.look();
    vi.setSystemTime(NOW + 1_000);
    for (let n = 1; n <= 3; n += 1) await t.addTrack(Date.now() + n - 10);
    await t.play(NOW, "Older");
    await t.look({ sendsPerCheck: 1 });
    await t.play(NOW + 500, "Newer");
    t.sent.length = 0;
    await t.look({ sendsPerCheck: 1 });
    expect(t.events()).toEqual(["track.changed"]);
    expect(t.sent[0]!.init.body as string).toContain("Newer");
    t.answer.status = 500;
    await t.play(NOW + 900, "Stuck");
    await t.look({ sendsPerCheck: 1 });
    vi.setSystemTime(NOW + 3_600_000);
    t.sent.length = 0;
    await t.look({ sendsPerCheck: 10 });
    expect(t.events()).not.toContain("track.changed");
  });
});
