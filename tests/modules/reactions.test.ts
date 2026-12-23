import { afterEach, describe, expect, it, vi } from "vitest";
import { SERVER_MODULES } from "../../modules/server";
import { moduleContext } from "../../worker/modules";
import { pressed, rememberedVote, rememberVote, REMEMBERED, voterId } from "../../modules/reactions/model/voting";
import { reactionsSettings } from "../../modules/reactions/server/settings";
import { station } from "./support";

afterEach(() => vi.useRealTimers());

const voter = (n: number) => `voter-0000-0000-${String(n).padStart(4, "0")}`;

async function likes() {
  const s = await station();
  const track = await s.addTrack(1);
  const vote = (body: { voter: string; value: number; id?: string; kind?: string }, ip = "1.1.1.1") =>
    s.call("/api/modules/reactions/vote", { method: "POST", body: { kind: "track", id: track, ...body }, ip });
  const counts = async (id = track, kind = "track") => (await s.call(`/api/modules/reactions/counts?kind=${kind}&id=${id}`, { as: "admin" })).json();
  return { ...s, track, vote, counts };
}

describe("likes on the server", () => {
  it("counts one vote per browser, changes it, and takes it back", async () => {
    const t = await likes();
    expect((await t.vote({ voter: voter(1), value: 1 })).status).toBe(200);
    await t.vote({ voter: voter(1), value: 1 });
    expect(await t.counts()).toMatchObject({ likes: 1, dislikes: 0 });
    await t.vote({ voter: voter(1), value: -1 });
    expect(await t.counts()).toMatchObject({ likes: 0, dislikes: 1 });
    await t.vote({ voter: voter(1), value: 0 });
    expect(await t.counts()).toMatchObject({ likes: 0, dislikes: 0 });
  });

  it("offers other modules the counts of the tracks that have any", async () => {
    const t = await likes();
    await t.vote({ voter: voter(1), value: 1 });
    await t.vote({ voter: voter(2), value: -1 });
    const signals = await moduleContext(t.services, SERVER_MODULES).signals();
    const unvoted = await t.addTrack(2);
    expect([...(await signals.trackScores!([t.track, unvoted]))]).toEqual([[t.track, { likes: 1, dislikes: 1 }]]);
  });

  it("stops one address piling up votes under made-up browsers, and lets another address vote", async () => {
    const t = await likes();
    await t.services.settings.write(reactionsSettings, { ...reactionsSettings.defaults, votesPerAddress: 2 });
    expect((await t.vote({ voter: voter(1), value: 1 })).status).toBe(200);
    expect((await t.vote({ voter: voter(2), value: 1 })).status).toBe(200);
    expect((await t.vote({ voter: voter(3), value: 1 })).status).toBe(409);
    // A vote already counted can still be changed.
    expect((await t.vote({ voter: voter(2), value: -1 })).status).toBe(200);
    expect((await t.vote({ voter: voter(3), value: 1 }, "2.2.2.2")).status).toBe(200);
    expect(await t.counts()).toMatchObject({ likes: 2, dislikes: 1 });
  });

  it("takes votes only for songs and published replays", async () => {
    const t = await likes();
    const jingle = await t.addTrack(2, { jingle: true });
    expect((await t.vote({ voter: voter(1), value: 1, id: jingle })).status).toBe(409);
    expect((await t.vote({ voter: voter(1), value: 1, id: "nothing" })).status).toBe(409);
    const ident = await t.addTrack(3);
    await t.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES ('j', 'Idents', 'general', 1, 1, 1, 1)");
    await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('j', ?, 0)", [ident]);
    expect((await t.vote({ voter: voter(1), value: 1, id: ident })).status).toBe(409);
    const replay = (id: string, published: number) =>
      t.db.execute(
        "INSERT INTO replays (id, channel_id, host_user_id, host_name, title, description, started_at_utc_ms, seen_at_utc_ms, ended_at_utc_ms, tracks_json, published, allow_jumping) VALUES (?, 'default', 'dj', 'dj', 't', '', 1, 2, 3, '[]', ?, 1)",
        [id, published],
      );
    await replay("shown", 1);
    await replay("hidden", 0);
    expect((await t.vote({ voter: voter(1), value: 1, id: "shown", kind: "replay" })).status).toBe(200);
    expect((await t.vote({ voter: voter(1), value: 1, id: "hidden", kind: "replay" })).status).toBe(409);
    expect(await t.counts("shown", "replay")).toMatchObject({ likes: 1 });
  });

  it("refuses bad votes, limits how often one address may press, and shows counts to admins only", async () => {
    const t = await likes();
    expect((await t.vote({ voter: "short", value: 1 })).status).toBe(400);
    expect((await t.vote({ voter: voter(1), value: 2 })).status).toBe(400);
    await t.services.settings.write(reactionsSettings, { ...reactionsSettings.defaults, vote: { maxRequests: 5, windowSeconds: 3600 } });
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) statuses.push((await t.vote({ voter: voter(1), value: 1 })).status);
    expect(statuses).toContain(429);
    const path = `/api/modules/reactions/counts?kind=track&id=${t.track}`;
    expect((await t.call(path)).status).toBe(401);
    expect((await t.call(path, { as: "dj" })).status).toBe(403);
    expect((await t.call(path, { as: "listener" })).status).toBe(403);
  });
});

describe("what the browser remembers", () => {
  const memory = () => {
    const kept = new Map<string, string>();
    return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
  };

  it("keeps one id and each vote, and pressing again takes it back", () => {
    const store = memory();
    expect(voterId(store, () => "first")).toBe("first");
    expect(voterId(store, () => "second")).toBe("first");
    rememberVote(store, "track:a", 1);
    expect(rememberedVote(store, "track:a")).toBe(1);
    expect(rememberedVote(store, "track:b")).toBe(0);
    expect(pressed(1, 1)).toBe(0);
    expect(pressed(1, -1)).toBe(-1);
    rememberVote(store, "track:a", 0);
    expect(rememberedVote(store, "track:a")).toBe(0);
  });

  it("forgets the oldest votes, and copes with a store that is broken or refuses", () => {
    const store = memory();
    for (let i = 0; i <= REMEMBERED; i += 1) rememberVote(store, `track:${i}`, 1);
    expect(rememberedVote(store, "track:0")).toBe(0);
    expect(rememberedVote(store, `track:${REMEMBERED}`)).toBe(1);
    store.setItem("euno.reactions.votes", "not json");
    expect(rememberedVote(store, "track:1")).toBe(0);
    const refusing = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
    expect(voterId(refusing, () => "made")).toBe("made");
    expect(() => rememberVote(refusing, "track:a", 1)).not.toThrow();
  });
});
