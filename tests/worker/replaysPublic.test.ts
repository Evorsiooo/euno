import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { SqlReplayStore } from "../../platform/adapters/replays";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createPublicReplays } from "../../worker/replaysPublic";
import { createApiRoutes } from "../../worker/routes";
import { makeServices } from "./support/services";

const T0 = 1_700_000_000_000;

function build() {
  const services = makeServices();
  const store = new SqlReplayStore(services.usage.database);
  const runtime = createPublicReplays(services);
  const app = new Hono<{ Bindings: Record<string, never> }>();
  registerRoutes(app, createApiRoutes<Record<string, never>>({ resolvePublicReplays: () => runtime }), createRuntimeDeps(services, parseAppConfig({})));
  const get = async (path: string) => {
    const response = await app.request(path);
    return { status: response.status, body: await response.json<Record<string, never>>(), cache: response.headers.get("cache-control") };
  };
  /** A finished show of one minute that began `minute` minutes after the first. */
  const show = async (id: string, minute: number, published: boolean, ended = true) => {
    const startedAtUtcMs = T0 + minute * 60_000;
    await store.add({ id, channelId: "default", hostUserId: "secret-account", hostName: "Sam", title: id, startedAtUtcMs });
    if (ended) await store.close(id, startedAtUtcMs + 60_000, [{ atMs: 0, trackId: "gone", title: "Song", artist: "Band", durationMs: 30_000, isJingle: false }]);
    if (published) await store.edit(id, { published: true });
  };
  return { services, get, show };
}

describe("public replays", () => {
  it("lists only finished, published shows, newest first, with nothing about accounts", async () => {
    const t = build();
    await t.show("old", 0, true);
    await t.show("new", 5, true);
    await t.show("hidden", 2, false);
    await t.show("on-air", 9, true, false);
    const listed = await t.get("/api/replays");
    expect(listed.cache).toContain("public");
    expect(listed.body).toEqual({ ok: true, next: null, replays: [{ id: "new", title: "new", hostName: "Sam", startedAtUtcMs: T0 + 300_000, durationMs: 60_000 }, { id: "old", title: "old", hostName: "Sam", startedAtUtcMs: T0, durationMs: 60_000 }] });
  });

  it("pages by start time", async () => {
    const t = build();
    await t.services.settings.save("replays", { ...SETTINGS_GROUPS.replays.defaults, listPageSize: 1 });
    await t.show("old", 0, true);
    await t.show("new", 5, true);
    const first = await t.get("/api/replays");
    expect(first.body).toMatchObject({ replays: [{ id: "new" }], next: T0 + 300_000 });
    expect((await t.get(`/api/replays?before=${T0 + 300_000}`)).body).toMatchObject({ replays: [{ id: "old" }], next: null });
  });

  it("gives a published show with its tracks, and nothing for any other", async () => {
    const t = build();
    await t.show("open", 0, true);
    await t.show("hidden", 2, false);
    expect((await t.get("/api/replays/show?id=open")).body).toMatchObject({ replay: { id: "open", allowJumping: true, voice: [], tracks: [{ title: "Song", url: null }] } });
    expect((await t.get("/api/replays/show?id=hidden")).status).toBe(404);
    expect((await t.get("/api/replays/show?id=open&channelId=other")).status).toBe(404);
  });

  it("gives what was done at the desk, and drops it with the show", async () => {
    const t = build();
    const store = new SqlReplayStore(t.services.usage.database);
    await t.show("desk", 0, true);
    const load = { atMs: 1_000, type: "deck.load", payload: { deckId: "A", trackId: "gone" }, track: { title: "Deck song", artist: "Band", durationMs: 30_000, integratedLufs: null } };
    await store.addDesk("desk", 3, load, 4);
    await store.addDesk("desk", 4, { atMs: 2_000, type: "deck.play", payload: { deckId: "A" } }, 4);
    // Past the admin's number of commands only one stop for the decks is kept.
    await store.addDesk("desk", 5, { atMs: 3_000, type: "deck.pause", payload: { deckId: "A" } }, 4);
    await store.addDesk("desk", 6, { atMs: 4_000, type: "deck.play", payload: { deckId: "A" } }, 4);
    // The track is not in the Library: it keeps its name and has no file.
    expect((await t.get("/api/replays/show?id=desk")).body).toMatchObject({
      replay: { desk: { events: [{ atMs: 1_000, type: "deck.load" }, { atMs: 2_000, type: "deck.play" }, { atMs: 3_000, type: "broadcast.end" }], tracks: { gone: { title: "Deck song", url: "" } }, holdMs: 8_000 } },
    });
    await store.remove("desk");
    expect(await store.desk("desk")).toEqual([]);
  });

  it("sends each song's cover art, and none for a jingle", async () => {
    const services = makeServices();
    const store = new SqlReplayStore(services.usage.database);
    await store.add({ id: "c", channelId: "default", hostUserId: "u", hostName: "Sam", title: "c", startedAtUtcMs: T0 });
    await store.close("c", T0 + 60_000, [
      { atMs: 0, trackId: "song", title: "Song", artist: "Band", durationMs: 30_000, isJingle: false },
      { atMs: 30_000, trackId: "ident", title: "Ident", artist: "Station", durationMs: 5_000, isJingle: true },
    ]);
    await store.addDesk("c", 1, { atMs: 1_000, type: "deck.load", payload: { deckId: "A", trackId: "song" }, track: { title: "Song", artist: "Band", durationMs: 30_000, integratedLufs: null } }, 4);
    await store.edit("c", { published: true });
    const runtime = createPublicReplays(services, (ids) => Promise.resolve(new Map(ids.map((id) => [id, `/covers/${id}`]))));
    const show = await runtime.show("default", "c");
    expect(show?.tracks.map((track) => track.coverUrl)).toEqual(["/covers/song", null]);
    expect(show?.desk?.tracks["song"]?.coverUrl).toBe("/covers/song");
  });

  it("plays without pictures when they cannot be read", async () => {
    const t = build();
    await t.show("open", 0, true);
    const runtime = createPublicReplays(t.services, () => Promise.reject(new Error("down")));
    expect((await runtime.show("default", "open"))?.tracks.map((track) => track.coverUrl)).toEqual([null]);
  });

  it("does not name jingles", async () => {
    const t = build();
    const store = new SqlReplayStore(t.services.usage.database);
    await store.add({ id: "j", channelId: "default", hostUserId: "u", hostName: "Sam", title: "j", startedAtUtcMs: T0 });
    await store.close("j", T0 + 60_000, [{ atMs: 0, trackId: "x", title: "Secret ident", artist: "Station", durationMs: 5_000, isJingle: true }]);
    await store.edit("j", { published: true });
    expect((await t.get("/api/replays/show?id=j")).body).toMatchObject({ replay: { tracks: [{ title: "", artist: "", isJingle: true }] } });
  });

  it("switches jumping off for every show when the station does", async () => {
    const t = build();
    await t.services.settings.save("replays", { ...SETTINGS_GROUPS.replays.defaults, allowJumping: false });
    await t.show("open", 0, true);
    expect((await t.get("/api/replays/show?id=open")).body).toMatchObject({ replay: { allowJumping: false } });
  });
});
