import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SqlLibraryStore } from "../../platform/adapters/library";
import { SqlStudioSessionStore } from "../../platform/adapters/studio";
import { makePrincipal, type SessionPrincipal } from "../../platform/contracts";
import { createStudioCommandLog } from "../../core/studio/commandLog";
import { createRuntimeDeps, type AppServices } from "../../worker/app";
import { createDeskAir } from "../../worker/deskAir";
import { createPlayHistory } from "../../worker/history";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";
import { createStudioSessionService } from "../../worker/services";
import { makeServices, openTestDatabase } from "./support/services";

const T0 = 1_700_000_000_000;

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => vi.useRealTimers());

const who = (userId: string, role: SessionPrincipal["role"], channels: readonly string[] | "all" = ["main"]): SessionPrincipal =>
  makePrincipal({ userId, role, channels: channels === "all" ? { kind: "all" } : { kind: "channels", channelIds: channels }, issuedAtUtcMs: T0, expiresAtUtcMs: T0 + 3_600_000 });

interface Reply {
  readonly ok?: boolean;
  readonly seq?: number;
  readonly sessionId?: string;
}
interface Sync {
  readonly status: string;
  readonly sessionId?: string;
  readonly live?: boolean;
  readonly lastSeq?: number;
  readonly snapshot?: { readonly live: boolean; readonly micMuted: Record<string, boolean>; readonly decks: { readonly A: { readonly playing: boolean; readonly pfl: boolean } } };
  readonly commands?: readonly { readonly type: string; readonly actorId: string; readonly seq: number; readonly payload: Record<string, unknown> }[];
  readonly nextPollSeconds?: number;
}

function build() {
  const services = makeServices();
  const studioSessions = createStudioSessionService(services.coordinator, services.usage, () => {});
  const library = new SqlLibraryStore(services.usage.database);
  const addTrack = async (id: string, isJingle = false) => {
    await services.usage.database.execute(
      "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)",
      [`obj-${id}`, `audio/${id}`, `hash-${id}`],
    );
    const cues = { startMs: null, introMs: null, outroMs: null, endMs: null };
    await library.add({ id, storedObjectId: `obj-${id}`, title: id, artist: "A", album: "B", durationMs: 1000, bpm: null, energy: null, camelotKey: null, beatOffsetMs: null, integratedLufs: null, cues, isJingle, allowLoopMix: false, createdAtUtcMs: isJingle ? 2 : 1 });
  };
  const appFor = (principal: SessionPrincipal | null) => {
    const app = new Hono<{ Bindings: Record<string, never> }>();
    const deps = {
      ...createRuntimeDeps(services, parseAppConfig({})),
      authenticate: () => Promise.resolve({ authenticated: principal !== null, principal }),
      recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
      checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: T0 }),
      deriveActorKey: () => Promise.resolve("actor"),
    };
    const resolveLibrary = () => ({
      settings: () => services.settings.get("library"),
      list: async (query: Parameters<typeof library.list>[0] extends infer Q ? Omit<Q, "limit"> : never) => ({ tracks: await library.list({ ...query, limit: 10 }), more: false }),
      edit: () => Promise.resolve("done" as const),
      remove: () => Promise.resolve(),
      putBack: () => Promise.resolve(false),
      audioUrl: () => Promise.resolve("not_found" as const),
      track: (id: string) => library.get(id),
      audioUrls: (ids: readonly string[]) => Promise.resolve(new Map(ids.map((id) => [id, `https://cdn.test/${id}`]))),
    });
    const history = createPlayHistory(services);
    const desk = createDeskAir({ studioSessions } as unknown as AppServices, resolveLibrary(), history, () => Promise.resolve("Sam"));
    const routes = createApiRoutes<Record<string, never>>({ resolveStudioSessions: () => studioSessions, resolveSettings: () => services.settings, resolveLibrary, resolveDeskAir: () => desk });
    registerRoutes(app, routes, deps);
    return app;
  };
  /** Takes the lease for `userId` the way the lease route does, and gives back its epoch. */
  const lease = async (userId: string, channelId = "main") => (await services.coordinator.acquireLease({ channelId, holderId: userId, ttlSeconds: 30 })).epoch;
  const send = (principal: SessionPrincipal | null, body: unknown) =>
    appFor(principal).request("/api/studio/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const sync = async () => {
    const res = await appFor(null).request("/api/studio/sync?channelId=main");
    return { res, body: await res.json<Sync>() };
  };
  const tracks = (principal: SessionPrincipal | null, query: string) => appFor(principal).request(`/api/studio/tracks?${query}`);
  const queue = (principal: SessionPrincipal | null) => appFor(principal).request("/api/studio/queue?channelId=main");
  const played = () => createPlayHistory(services).list({ channelId: "main", includeJingles: false, toUtcMs: undefined, fromUtcMs: undefined });
  return { services, studioSessions, lease, send, sync, addTrack, tracks, queue, played };
}

const dj = who("dj-a", "dj");
const otherDj = who("dj-b", "dj");
const start = { type: "broadcast.start", payload: { mode: "voice_over_autodj", title: "Night" } };
const duck = (ducked: boolean) => ({ type: "autodj.duck", payload: { ducked, targetGainLinear: 0.3 } });

/** A live show under dj-a. */
async function live() {
  const t = build();
  await t.addTrack("track-1");
  const epoch = await t.lease("dj-a");
  const res = await t.send(dj, { channelId: "main", epoch, command: start });
  expect(res.status).toBe(200);
  const { sessionId } = await res.json<Reply>();
  const command = (c: unknown, extra: Record<string, unknown> = {}) => t.send(dj, { channelId: "main", epoch, sessionId, command: c, ...extra });
  return { ...t, epoch, sessionId: sessionId as string, command };
}

describe("studio command and sync routes", () => {
  it("gives the queue only to someone who may run the studio on that channel", async () => {
    const t = build();
    expect((await t.queue(null)).status).toBe(401);
    expect((await t.queue(who("l", "listener"))).status).toBe(403);
    expect((await t.queue(who("dj-x", "dj", ["other"]))).status).toBe(403);
  });

  it("numbers commands on the server and lets anyone read them back without account ids or mic state", async () => {
    const t = await live();
    // What the browser claims about itself is replaced.
    const res = await t.command({ ...duck(true), seq: 99, actorId: "someone-else", sentAtUtcMs: 1, channelId: "other" });
    expect(await res.json<Reply>()).toMatchObject({ ok: true, seq: 2 });
    for (const private_ of [
      { type: "mic.mute", payload: { hostId: "dj-a", muted: true } },
      { type: "deck.pfl", payload: { deckId: "A", enabled: true } },
    ]) {
      expect((await t.command(private_)).status).toBe(200);
    }
    expect((await t.command({ type: "autodj.skip", payload: { reason: "private note" } })).status).toBe(200);

    const { res: answer, body } = await t.sync();
    expect(answer.headers.get("cache-control")).toBe("public, max-age=2");
    expect(body).toMatchObject({ status: "ok", sessionId: t.sessionId, live: true, lastSeq: 5, nextPollSeconds: 5 });
    expect(body.commands?.map((c) => [c.seq, c.type])).toEqual([[1, "broadcast.start"], [2, "autodj.duck"], [5, "autodj.skip"]]);
    expect(body.commands?.every((c) => c.actorId === "host")).toBe(true);
    expect(body.snapshot).toMatchObject({ live: true, micMuted: {}, decks: { A: { pfl: false } } });
    expect(JSON.stringify(body)).not.toMatch(/dj-a|private note|mic\.mute|muted/);
  });

  it("never lets a later command take effect before an earlier one", async () => {
    const t = await live();
    const later = Date.now() + 4_000;
    await t.command({ ...duck(true), applyAtUtcMs: later });
    await t.command(duck(false));
    const { body } = await t.sync();
    const last = body.commands?.at(-1) as { applyAtUtcMs?: number } | undefined;
    expect(last?.applyAtUtcMs).toBeGreaterThanOrEqual(later - 100);
    expect(body.snapshot).toMatchObject({ autodj: { ducked: false } });
  });

  it("holds desk changes back by the admin's delay, and says where the tracks on the decks are", async () => {
    const t = await live();
    await t.services.settings.save("studioProtocol", { ...(await t.services.settings.get("studioProtocol")), deskDelaySeconds: 1 });
    await t.command({ type: "deck.load", payload: { deckId: "A", trackId: "track-1" } });
    await t.command({ type: "deck.play", payload: { deckId: "A", positionMs: 0 } });
    const { body } = await t.sync();
    const play = body.commands?.at(-1) as unknown as { sentAtUtcMs: number; applyAtUtcMs?: number };
    expect(play.applyAtUtcMs).toBe(play.sentAtUtcMs + 8_000);
    expect(body).toMatchObject({ deskTracks: { "track-1": { url: "https://cdn.test/track-1", title: "track-1", artist: "A", durationMs: 1000 } } });
    expect(body.snapshot).toMatchObject({ decks: { A: { trackId: "track-1", playing: true, positionAtUtcMs: play.sentAtUtcMs + 8_000 } } });
    // The history lists it from when listeners hear it.
    vi.setSystemTime(play.sentAtUtcMs + 8_000);
    expect((await t.played()).tracks).toMatchObject([{ trackId: "track-1", djName: "Sam", startedAtUtcMs: play.sentAtUtcMs + 8_000 }]);
  });

  it("answers none before any show, and takes the cache and poll times from the admin settings", async () => {
    const t = build();
    expect((await t.sync()).body).toEqual({ status: "none", nextPollSeconds: 60 });
    await t.services.settings.save("studioProtocol", { ...(await t.services.settings.get("studioProtocol")), syncCacheSeconds: 0, idlePollSeconds: 120 });
    const { res, body } = await t.sync();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body.nextPollSeconds).toBe(120);
  });

  it("does not read the database once for each made-up channel id, and finds another server's show within an idle poll", async () => {
    const t = build();
    const epoch = await t.lease("dj-a");
    const load = vi.spyOn(SqlStudioSessionStore.prototype, "load");
    const list = vi.spyOn(SqlStudioSessionStore.prototype, "channelIds");
    const other = createStudioSessionService(t.services.coordinator, t.services.usage, () => {});
    for (const id of ["x1", "x2", "x3"]) expect(await other.sync(id)).toMatchObject({ status: "none" });
    expect([list.mock.calls.length, load.mock.calls.length]).toEqual([1, 0]);
    expect((await t.send(dj, { channelId: "main", epoch, command: start })).status).toBe(200);
    load.mockClear();
    expect(await other.sync("main")).toMatchObject({ status: "none" });
    vi.setSystemTime(T0 + 60_000);
    expect(await other.sync("main")).toMatchObject({ status: "ok" });
    load.mockRestore();
    list.mockRestore();
  });

  it("sends only the admin's number of recent commands", async () => {
    const t = await live();
    await t.services.settings.save("studioProtocol", { ...(await t.services.settings.get("studioProtocol")), syncMaxCommands: 1 });
    await t.command(duck(true));
    expect((await t.sync()).body.commands?.map((c) => c.seq)).toEqual([2]);
    await t.services.settings.save("studioProtocol", { ...(await t.services.settings.get("studioProtocol")), syncMaxCommands: 0 });
    expect((await t.sync()).body.commands).toEqual([]);
  });

  it("answers 401 to anonymous callers and 403 to listeners and DJs of another channel", async () => {
    const t = build();
    const body = { channelId: "main", epoch: 1, command: start };
    expect((await t.send(null, body)).status).toBe(401);
    expect((await t.send(who("l", "listener"), body)).status).toBe(403);
    expect((await t.send(who("d", "dj", ["other"]), body)).status).toBe(403);
  });

  it("refuses a sender without the lease or with another epoch", async () => {
    const t = build();
    expect((await t.send(dj, { channelId: "main", epoch: T0, command: start })).status).toBe(409);
    const epoch = await t.lease("dj-a");
    expect((await t.send(otherDj, { channelId: "main", epoch, command: start })).status).toBe(409);
    expect((await t.send(dj, { channelId: "main", epoch: epoch + 1, command: start })).status).toBe(409);
    expect((await t.sync()).body).toMatchObject({ status: "none" });
  });

  it("refuses commands that do not fit the show, and malformed ones with the generic 400", async () => {
    const t = build();
    const epoch = await t.lease("dj-a");
    expect((await t.send(dj, { channelId: "main", epoch, command: duck(true) })).status).toBe(409);
    const s = await live();
    expect((await s.command(duck(true), { sessionId: "not-this-one" })).status).toBe(409);
    expect((await s.command(start)).status).toBe(409);
    expect((await s.command({ type: "deck.gain", payload: { deckId: "A", gainDb: 500 } })).status).toBe(400);
    expect((await s.command({ type: "nothing", payload: {} })).status).toBe(400);
  });

  it("refuses a command naming a track that is not in the library", async () => {
    const t = await live();
    for (const command of [
      { type: "deck.load", payload: { deckId: "A", trackId: "gone" } },
      { type: "autodj.queue", payload: { trackId: "gone", position: "next" } },
      { type: "soundboard.trigger", payload: { padId: "1", clipTrackId: "gone" } },
    ]) {
      expect((await t.command(command)).status).toBe(400);
    }
    expect((await t.command({ type: "autodj.queue", payload: { trackId: "track-1", position: "next" } })).status).toBe(200);
  });

  it("tells listeners where a pressed pad's file is", async () => {
    const t = await live();
    expect((await t.command({ type: "soundboard.trigger", payload: { padId: "pad-1", clipTrackId: "track-1", onVoice: true } })).status).toBe(200);
    const { body } = await t.sync();
    expect(body.commands?.at(-1)).toMatchObject({ type: "soundboard.trigger", payload: { onVoice: true, url: "https://cdn.test/track-1" } });
  });

  it("lets a DJ of the channel look up tracks and jingles, and no one else", async () => {
    const t = build();
    await t.addTrack("song");
    await t.addTrack("sting", true);
    expect((await t.tracks(null, "channelId=main")).status).toBe(401);
    expect((await t.tracks(who("x", "listener"), "channelId=main")).status).toBe(403);
    expect((await t.tracks(who("dj-c", "dj", ["other"]), "channelId=main")).status).toBe(403);
    const res = await t.tracks(dj, "channelId=main&jingle=yes");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, next: null, tracks: [{ id: "sting", title: "sting", artist: "A", durationMs: 1000, cues: { startMs: null, introMs: null, outroMs: null, endMs: null }, isJingle: true, integratedLufs: null, bpm: null, beatOffsetMs: null, coverUrl: null, url: "https://cdn.test/sting" }] });
  });

  it("ends the show when its lease ends: released, expired or taken over", async () => {
    for (const end of ["release", "expire", "takeover"] as const) {
      vi.setSystemTime(T0);
      const t = await live();
      await t.services.settings.save("studioProtocol", { ...(await t.services.settings.get("studioProtocol")), deskDelaySeconds: 1 });
    await t.command({ type: "deck.load", payload: { deckId: "A", trackId: "track-1" } });
      await t.command({ type: "deck.play", payload: { deckId: "A" } });
      expect((await t.sync()).body.snapshot?.decks.A.playing).toBe(true);
      if (end === "release") await t.services.coordinator.releaseLease("main", "dj-a");
      if (end === "expire") vi.setSystemTime(T0 + 31_000);
      if (end === "takeover") await t.services.coordinator.forceReleaseLease("main");

      const nextEpoch = await t.lease(end === "takeover" ? "dj-b" : "dj-a");
      expect(nextEpoch).toBeGreaterThan(t.epoch);
      const { body } = await t.sync();
      expect(body).toMatchObject({ live: false, commands: [], nextPollSeconds: 60, snapshot: { live: false, decks: { A: { playing: false } } } });

      // The old holder's late command is refused, and the new holder cannot write into the ended show.
      expect((await t.command(duck(true))).status).toBe(409);
      const next = end === "takeover" ? otherDj : dj;
      expect((await t.send(next, { channelId: "main", epoch: nextEpoch, sessionId: t.sessionId, command: duck(true) })).status).toBe(409);
      // A new start works and begins a new session.
      const again = await t.send(next, { channelId: "main", epoch: nextEpoch, command: start });
      expect(again.status).toBe(200);
      expect((await again.json<Reply>()).sessionId).not.toBe(t.sessionId);
    }
  });

  it("is off air after broadcast.end, and another show may start", async () => {
    const t = await live();
    expect((await t.command({ type: "broadcast.end", payload: { reason: "host_ended" } })).status).toBe(200);
    expect((await t.sync()).body.live).toBe(false);
    expect((await t.command(duck(true))).status).toBe(409);
    expect((await t.send(dj, { channelId: "main", epoch: t.epoch, command: start })).status).toBe(200);
  });

  it("applies every one of several commands sent at once", async () => {
    const t = await live();
    const replies = await Promise.all([true, false, true, false].map(async (d) => (await t.command(duck(d))).json<Reply>()));
    expect(replies.map((r) => r.seq).sort()).toEqual([2, 3, 4, 5]);
    expect((await t.sync()).body.lastSeq).toBe(5);
  });

  it("answers a plain 503 when the database fails", async () => {
    const t = await live();
    vi.spyOn(t.services.usage.database, "query").mockRejectedValue(new Error("disk on fire"));
    for (const res of [await t.command(duck(true)), (await t.sync()).res]) {
      expect(res.status).toBe(503);
    }
    const body = await (await t.command(duck(true))).text();
    expect(body).not.toContain("disk");
  });
});

describe("SqlStudioSessionStore", () => {
  const state = createStudioCommandLog("main", "s1");

  it("saves only over the version it read, and refuses an older epoch", async () => {
    const store = new SqlStudioSessionStore(openTestDatabase());
    expect(await store.load("main")).toBeNull();
    expect(await store.save(state, 10, null, T0)).toBe("saved");
    expect(await store.save(state, 10, null, T0)).toBe("conflict");
    expect(await store.save(state, 20, 1, T0)).toBe("saved");
    expect(await store.save(state, 20, 1, T0)).toBe("conflict");
    expect(await store.save(state, 10, 2, T0)).toBe("fenced");
    expect((await store.load("main"))?.epoch).toBe(20);
  });

  it("drops a damaged row so the next show can start", async () => {
    const db = openTestDatabase();
    const store = new SqlStudioSessionStore(db);
    await store.save(state, 10, null, T0);
    await db.execute("UPDATE studio_sessions SET log_json = ?", ["{broken"]);
    expect(await store.load("main")).toBeNull();
    expect(await store.save(state, 10, null, T0)).toBe("saved");
  });
});
