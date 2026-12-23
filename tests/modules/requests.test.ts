import { afterEach, describe, expect, it, vi } from "vitest";
import { sent, tryAgain } from "../../modules/requests/model/words";
import { requestsSettings } from "../../modules/requests/server/settings";
import { NOW, station } from "./support";

afterEach(() => vi.useRealTimers());

type Song = { id: string; title: string };
type Waiting = { items: { id: string; trackId: string }[]; live: boolean };

const MINUTE = 60_000;
/** No waiting times, so a test meets only the rule it is about. */
const FREE = { ...requestsSettings.defaults, visitorWaitMinutes: 0, betweenRequestsMinutes: 0, sameSongMinutes: 0, sameArtistMinutes: 0 };

async function requests(rules: Partial<typeof requestsSettings.defaults> = {}, songs = 3) {
  const s = await station();
  const tracks: string[] = [];
  for (let n = 1; n <= songs; n += 1) tracks.push(await s.addTrack(n));
  await s.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES ('p', 'Favourites', 'general', 1, 0, 0, 1)");
  for (const [at, id] of tracks.entries()) await s.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('p', ?, ?)", [id, at]);
  const open = (ids: string[] = ["p"]) => s.call("/api/modules/requests/playlists", { method: "PUT", as: "admin", body: { open: ids } });
  await s.services.settings.write(requestsSettings, { ...FREE, playWithoutDj: false, ...rules });
  const ask = (trackId: string, ip = "1.1.1.1") => s.call("/api/modules/requests/request", { method: "POST", body: { trackId }, ip });
  const waiting = async () => (await s.call("/api/modules/requests/waiting", { as: "dj" })).json<Waiting>();
  const decide = (id: string, action: "play" | "remove", as = "dj") => s.call("/api/modules/requests/decide", { method: "POST", as, body: { id, action } });
  const queued = async () => {
    const body = await (await s.call("/api/timeline")).json<{ items: { trackId: string; startUtcMs: number }[] }>();
    return body.items;
  };
  return { ...s, tracks, open, ask, waiting, decide, queued };
}

describe("which songs can be asked for", () => {
  it("offers nothing until the admin opens a playlist, and never a jingle", async () => {
    const t = await requests();
    const jingle = await t.addTrack(9, { jingle: true });
    await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('p', ?, 9)", [jingle]);
    const list = async (query = "") => (await (await t.call(`/api/modules/requests/songs?q=${query}`)).json<{ songs: Song[] }>()).songs.map((song) => song.title);
    expect(await (await t.call("/api/modules/requests/open")).json()).toMatchObject({ open: false });
    expect(await list()).toEqual([]);
    expect((await t.ask(t.tracks[0]!)).status).toBe(429);
    expect((await t.open()).status).toBe(200);
    expect(await list()).toEqual(["Song 1", "Song 2", "Song 3"]);
    expect(await list("SONG%202")).toEqual(["Song 2"]);
    expect(await list("%25")).toEqual([]);
    expect((await t.ask(jingle)).status).toBe(429);
  });

  it("leaves out songs of a playlist in Jingle Mode", async () => {
    const t = await requests();
    await t.open();
    await t.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES ('j', 'Idents', 'general', 1, 1, 1, 2)");
    await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('j', ?, 0)", [t.tracks[0]!]);
    const { songs } = await (await t.call("/api/modules/requests/songs")).json<{ songs: Song[] }>();
    expect(songs.map((song) => song.title)).toEqual(["Song 2", "Song 3"]);
    expect((await t.ask(t.tracks[0]!)).status).toBe(429);
  });

  it("gives the list a page at a time", async () => {
    const t = await requests({ songsPerPage: 5 }, 7);
    await t.open();
    const page = async (after = "") => (await t.call(`/api/modules/requests/songs${after}`)).json<{ songs: Song[]; more: boolean }>();
    const first = await page();
    expect(first.songs).toHaveLength(5);
    expect(first.more).toBe(true);
    const rest = await page(`?after=${first.songs[4]!.id}`);
    expect(rest.songs.map((song) => song.title)).toEqual(["Song 6", "Song 7"]);
    expect(rest.more).toBe(false);
  });

  it("lets only an admin choose the playlists", async () => {
    const t = await requests();
    for (const [as, status] of [[undefined, 401], ["dj", 403], ["listener", 403]] as const) {
      expect((await t.call("/api/modules/requests/playlists", { method: "PUT", ...(as === undefined ? {} : { as }), body: { open: ["p"] } })).status).toBe(status);
    }
    await t.open(["p", "gone"]);
    const list = await (await t.call("/api/modules/requests/playlists", { as: "admin" })).json();
    expect(list).toMatchObject({ playlists: [{ id: "p", name: "Favourites", open: true }] });
  });
});

describe("waiting times", () => {
  const retry = async (response: Response) => (await response.json<{ retryAfterSeconds: number | null }>()).retryAfterSeconds;

  it("makes one listener wait, and says for how long", async () => {
    const t = await requests({ visitorWaitMinutes: 30 });
    await t.open();
    expect((await t.ask(t.tracks[0]!)).status).toBe(200);
    const refused = await t.ask(t.tracks[1]!);
    expect(refused.status).toBe(429);
    expect(await retry(refused)).toBe(30 * 60);
    expect((await t.ask(t.tracks[1]!, "2.2.2.2")).status).toBe(200);
    vi.setSystemTime(NOW + 30 * MINUTE);
    expect((await t.ask(t.tracks[2]!)).status).toBe(200);
  });

  it("spaces requests out across the whole station", async () => {
    const t = await requests({ betweenRequestsMinutes: 2 });
    await t.open();
    await t.ask(t.tracks[0]!);
    expect(await retry(await t.ask(t.tracks[1]!, "2.2.2.2"))).toBe(120);
    vi.setSystemTime(NOW + 2 * MINUTE);
    expect((await t.ask(t.tracks[1]!, "2.2.2.2")).status).toBe(200);
  });

  it("lets only one of two requests arriving together through", async () => {
    const t = await requests({ betweenRequestsMinutes: 2 });
    await t.open();
    const answers = await Promise.all([t.ask(t.tracks[0]!), t.ask(t.tracks[1]!, "2.2.2.2")]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 429]);
  });

  it("refuses a song or an artist heard too recently", async () => {
    const t = await requests({ sameSongMinutes: 120, sameArtistMinutes: 30 });
    await t.open();
    const heard = (trackId: string, artist: string, minutesAgo: number) =>
      t.db.execute(
        "INSERT INTO play_history (channel_id, started_at_utc_ms, track_id, title, artist, duration_ms, is_jingle) VALUES ('default', ?, ?, 't', ?, 1000, 0)",
        [NOW - minutesAgo * MINUTE, trackId, artist],
      );
    await heard(t.tracks[0]!, "someone", 100);
    await heard("another", "ARTIST 2", 10);
    expect(await retry(await t.ask(t.tracks[0]!))).toBe(20 * 60);
    expect(await retry(await t.ask(t.tracks[1]!))).toBe(20 * 60);
    expect((await t.ask(t.tracks[2]!)).status).toBe(200);
  });

  it("refuses a song already waiting and a full list, and drops what nobody played", async () => {
    const t = await requests({ maxWaiting: 2, waitingHours: 1 });
    await t.open();
    await t.ask(t.tracks[0]!);
    expect((await t.ask(t.tracks[0]!, "2.2.2.2")).status).toBe(429);
    await t.ask(t.tracks[1]!, "2.2.2.2");
    expect((await t.ask(t.tracks[2]!, "3.3.3.3")).status).toBe(429);
    vi.setSystemTime(NOW + 61 * MINUTE);
    expect((await t.waiting()).items).toEqual([]);
    expect((await t.ask(t.tracks[2]!, "3.3.3.3")).status).toBe(200);
    expect((await t.db.query("SELECT 1 FROM requests_requests")).rows).toHaveLength(1);
  });
});

describe("playing a request", () => {
  it("puts it after the planned music when nobody is live, moving nothing already planned", async () => {
    const t = await requests({ playWithoutDj: true });
    await t.open();
    const before = await t.queued();
    const answer = await t.ask(t.tracks[2]!);
    expect(await answer.json()).toMatchObject({ ok: true, queued: true });
    const after = await t.queued();
    expect(after.slice(0, before.length).map((item) => [item.trackId, item.startUtcMs])).toEqual(before.map((item) => [item.trackId, item.startUtcMs]));
    expect(after.at(-1)?.trackId).toBe(t.tracks[2]);
    expect((await t.waiting()).items).toEqual([]);
  });

  it("waits for a DJ when the station says so, who can queue or remove it", async () => {
    const t = await requests();
    await t.open();
    expect(await (await t.ask(t.tracks[0]!)).json()).toMatchObject({ queued: false });
    await t.ask(t.tracks[1]!, "2.2.2.2");
    const list = await t.waiting();
    expect(list.items.map((item) => item.trackId)).toEqual([t.tracks[0], t.tracks[1]]);
    expect(list.live).toBe(false);
    expect((await t.decide(list.items[1]!.id, "remove")).status).toBe(200);
    expect((await t.decide(list.items[0]!.id, "play")).status).toBe(200);
    expect((await t.queued()).at(-1)?.trackId).toBe(t.tracks[0]);
    expect((await t.waiting()).items).toEqual([]);
    // A second press changes nothing.
    expect((await t.decide(list.items[0]!.id, "play")).status).toBe(200);
  });

  it("lets only the DJ on air put it next during a show", async () => {
    const t = await requests({ playWithoutDj: true });
    await t.open();
    const lease = await t.services.coordinator.acquireLease({ channelId: "default", holderId: "dj", ttlSeconds: 300 });
    const start = await t.call("/api/studio/command", { method: "POST", as: "dj", body: { channelId: "default", epoch: lease.epoch, command: { type: "broadcast.start", payload: { mode: "voice_over_autodj" } } } });
    expect(start.status).toBe(200);
    // Live: nothing goes into the music by itself.
    expect(await (await t.ask(t.tracks[2]!)).json()).toMatchObject({ queued: false });
    const [item] = (await t.waiting()).items;
    expect((await t.decide(item!.id, "play", "other")).status).toBe(409);
    expect((await t.waiting()).items).toHaveLength(1);
    expect((await t.decide(item!.id, "play")).status).toBe(200);
    const queue = await (await t.call("/api/studio/queue?channelId=default", { as: "dj" })).json<{ items: { title: string }[] }>();
    expect(queue.items[1]?.title).toBe("Song 3");
  });

  it("keeps a request waiting while the DJ is on the decks", async () => {
    const t = await requests({ playWithoutDj: true });
    await t.open();
    const lease = await t.services.coordinator.acquireLease({ channelId: "default", holderId: "dj", ttlSeconds: 300 });
    await t.call("/api/studio/command", { method: "POST", as: "dj", body: { channelId: "default", epoch: lease.epoch, command: { type: "broadcast.start", payload: { mode: "dj_desk" } } } });
    await t.ask(t.tracks[2]!);
    const list = await t.waiting();
    expect(list).toMatchObject({ live: true, desk: true });
    const answer = await t.decide(list.items[0]!.id, "play");
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "ON_THE_DESK" } });
    expect((await t.waiting()).items).toHaveLength(1);
  });

  it("puts what a show left waiting into the music when somebody next opens Home", async () => {
    const t = await requests({ playWithoutDj: true });
    await t.open();
    const lease = await t.services.coordinator.acquireLease({ channelId: "default", holderId: "dj", ttlSeconds: 300 });
    await t.call("/api/studio/command", { method: "POST", as: "dj", body: { channelId: "default", epoch: lease.epoch, command: { type: "broadcast.start", payload: { mode: "voice_over_autodj" } } } });
    await t.ask(t.tracks[2]!);
    await t.call("/api/modules/requests/open");
    expect((await t.waiting()).items).toHaveLength(1);
    await t.services.coordinator.releaseLease("default", "dj");
    // The show's end is seen once the shared answer about it has run out.
    vi.setSystemTime(Date.now() + MINUTE);
    await t.call("/api/modules/requests/open");
    expect((await t.waiting()).items).toEqual([]);
    expect((await t.queued()).at(-1)?.trackId).toBe(t.tracks[2]);
  });

  it("keeps listeners out of the studio list", async () => {
    const t = await requests();
    expect((await t.call("/api/modules/requests/waiting")).status).toBe(401);
    expect((await t.call("/api/modules/requests/waiting", { as: "listener" })).status).toBe(403);
    expect((await t.decide("x", "remove", "listener")).status).toBe(403);
  });
});

describe("the admin's numbers for requests", () => {
  it("lists only so many playlists, puts so many in at once and shares the answer for so long", async () => {
    const t = await requests({ playWithoutDj: false, listedPlaylists: 10, playedAtOnce: 1, cacheSeconds: 7 });
    await t.open();
    for (let n = 1; n <= 11; n += 1) await t.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES (?, ?, 'general', 1, 0, 0, 2)", [`x${n}`, `Z ${n}`]);
    const { playlists } = await (await t.call("/api/modules/requests/playlists", { as: "admin" })).json<{ playlists: unknown[] }>();
    expect(playlists).toHaveLength(10);
    await t.ask(t.tracks[0]!);
    await t.ask(t.tracks[1]!, "2.2.2.2");
    await t.services.settings.write(requestsSettings, { ...FREE, playWithoutDj: true, listedPlaylists: 10, playedAtOnce: 1, cacheSeconds: 7 });
    expect((await t.call("/api/modules/requests/open")).headers.get("cache-control")).toBe("public, max-age=7");
    expect((await t.waiting()).items).toHaveLength(1);
  });
});

describe("asking whether requests are open", () => {
  it("is limited per visitor by the admin's number, and a refused call moves nothing into the music", async () => {
    const t = await requests({ playWithoutDj: false, openCheck: { maxRequests: 5, windowSeconds: 60 } });
    await t.open();
    await t.ask(t.tracks[0]!);
    const check = (ip?: string) => t.call("/api/modules/requests/open", ip === undefined ? {} : { ip });
    for (let i = 0; i < 5; i += 1) expect((await check()).status).toBe(200);
    await t.services.settings.write(requestsSettings, { ...FREE, playWithoutDj: true, openCheck: { maxRequests: 5, windowSeconds: 60 } });
    const refused = await check();
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).not.toBeNull();
    expect((await t.waiting()).items).toHaveLength(1);
    expect((await check("9.9.9.9")).status).toBe(200);
    expect((await t.waiting()).items).toEqual([]);
  });
});

describe("what a listener is told", () => {
  it("says when to try again and nothing else", () => {
    expect(tryAgain(null)).toBe("Try again later.");
    expect(tryAgain(30)).toBe("Try again in 1 minute.");
    expect(tryAgain(1_200)).toBe("Try again in 20 minutes.");
    expect(tryAgain(3_600)).toBe("Try again in 1 hour.");
    expect(tryAgain(7_300)).toBe("Try again in 3 hours.");
    expect(sent(true)).not.toBe(sent(false));
  });
});
