import { describe, expect, it } from "vitest";
import { analyticsServerModule } from "../../modules/analytics/server";
import { recordBeat } from "../../modules/analytics/server/store";
import { allowedByCaps, capped, hasCaps, type PlayCaps } from "../../modules/compliance/separation";
import { complianceServerModule } from "../../modules/compliance/server";
import { anyOpen, claim, openSongs, waiting } from "../../modules/requests/server/store";
import { SERVER_MODULES } from "../../modules/server";
import { labelOf } from "../../app/features/advanced-settings/model/words";
import { callInsServerModule } from "../../modules/call-ins/server";
import { countryOf, isBlocked } from "../../modules/compliance/server/geo";
import { addBusinessDays } from "../../modules/compliance/ui/days";
import { unanswered } from "../../app/widgets/module-slot";
import { complianceClientModule } from "../../modules/compliance/ui";
import { listenersAt, playsPage, tuningHours } from "../../modules/compliance/server/reports";
import { complianceSettings, US_LIMITS } from "../../modules/compliance/server/settings";
import { saveRights } from "../../modules/compliance/server/store";
import { athFile, csvFile, soundExchangeFile, tsvFile } from "../../modules/compliance/ui/formats";
import type { Play, Sender } from "../../modules/compliance/ui/parse";
import type { PlayHistoryEntry, TrackCandidate } from "../../core";
import { SqlAutoDjStore } from "../../platform/adapters/autoDj";
import { SqlPlayHistoryStore } from "../../platform/adapters/history";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { moduleAdjustments, moduleContext, moduleMigrations } from "../../worker/modules";
import { makeServices } from "../worker/support/services";

const ORIGIN = "https://euno.test";
const MODULES = [analyticsServerModule, complianceServerModule, callInsServerModule];
const TRACK = "00000000-0000-4000-8000-000000000001";
const NOW = 1_000_000_000;

const song = (albumKey: string, artistKey: string, atMinutesAgo: number): PlayHistoryEntry => ({
  trackId: `${albumKey}-${atMinutesAgo}`,
  artistKey,
  albumKey,
  playedAtUtcMs: NOW - atMinutesAgo * 60_000,
  isJingle: false,
});
const candidate = (albumKey: string, artistKey: string): TrackCandidate => ({ trackId: albumKey, artistKey, albumKey, weight: 1, isJingle: false }) as TrackCandidate;
const us: PlayCaps = { ...US_LIMITS, windowMs: US_LIMITS.limitWindowMinutes * 60_000 };
const names = (tracks: readonly TrackCandidate[]) => tracks.map((track) => track.albumKey);

describe("play limits", () => {
  const two = [candidate("a", "x"), candidate("b", "y")];

  it("are off until a number is set", () => {
    expect(hasCaps({ ...us, maxSongsPerAlbum: 0, maxAlbumSongsBackToBack: 0, maxSongsPerArtist: 0, maxArtistSongsBackToBack: 0 })).toBe(false);
    expect(hasCaps(us)).toBe(true);
  });

  it("stop a third song in a row from one album, and a fourth in three hours", () => {
    expect(names(allowedByCaps(two, [song("a", "x", 4), song("a", "x", 8)], NOW, us))).toEqual(["b"]);
    const spread = [song("c", "z", 1), song("a", "x", 10), song("c", "z", 20), song("a", "x", 30), song("c", "z", 40), song("a", "x", 50)];
    expect(names(allowedByCaps(two, spread, NOW, us))).toEqual(["b"]);
    const long = [song("c", "z", 1), song("a", "x", 200), song("a", "x", 210), song("a", "x", 220)];
    expect(names(allowedByCaps(two, long, NOW, us))).toEqual(["a", "b"]);
  });

  it("never leave nothing to play", () => {
    const only = [candidate("a", "x")];
    expect(allowedByCaps(only, [song("a", "x", 1), song("a", "x", 2), song("a", "x", 3), song("a", "x", 4)], NOW, us)).toEqual(only);
  });

  it("give way before the song on air plays twice in a row", () => {
    // Album "b" is full, so the limits alone would leave only the song on air.
    const history = [song("a", "x", 1), song("b", "y", 10), song("b", "y", 20), song("b", "y", 30), song("b", "y", 40)];
    let offered: readonly string[] = [];
    const spy = { id: "spy", selectNextTrack: (context: { candidates: readonly TrackCandidate[] }) => ((offered = names(context.candidates)), null) };
    const context = { candidates: two, history, nowUtcMs: NOW, currentTrack: two[0]! };
    capped(spy, us).selectNextTrack(context as unknown as Parameters<ReturnType<typeof capped>["selectNextTrack"]>[0]);
    expect(offered).toEqual(["b"]);
  });
});

async function station() {
  const services = makeServices();
  const db = services.usage.database;
  await applyMigrations(db, moduleMigrations(MODULES));
  await services.settings.save("modules", { enabled: ["analytics", "compliance"] });
  await db.execute("INSERT INTO stored_objects (id, target_id, object_key, size_bytes, content_type, created_at_utc_ms) VALUES ('o', 't', 'k', 1, 'audio/mpeg', 1)").catch(() => undefined);
  await db.execute(
    `INSERT INTO tracks (id, stored_object_id, title, artist, album, artist_key, album_key, duration_ms, is_jingle, allow_loop_mix, created_at_utc_ms) VALUES ('${TRACK}', 'o', 'Song', 'Band', 'Record', 'band', 'record', 1000, 0, 0, 1)`,
  );
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: "euno-session-secret-0123456789abcdef" }), MODULES);
  return { services, db, app, context: moduleContext(services, MODULES) };
}

describe("the legal routes and data", () => {
  it("refuse anyone who is not signed in", async () => {
    const t = await station();
    for (const path of [`track?trackId=${TRACK}`, "plays?from=0&to=1", "report-info?from=0&to=1"]) {
      expect((await t.app.request(`${ORIGIN}/api/modules/compliance/${path}`)).status).toBe(401);
    }
  });

  it("takes a track off the air and puts it back", async () => {
    const t = await station();
    const store = new SqlAutoDjStore(t.db);
    expect(await t.context.library.setBlocked(TRACK, true)).toBe(true);
    expect((await t.context.library.tracks([TRACK])).get(TRACK)?.blocked).toBe(true);
    expect(await store.track(TRACK)).toBeNull();
    expect(await t.context.library.setBlocked(TRACK, false)).toBe(true);
    expect(await t.context.library.setBlocked("nothing", true)).toBe(false);
  });

  it("changes the Auto-DJ only while a limit is set and the module is on", async () => {
    const t = await station();
    expect(await moduleAdjustments(t.services, MODULES, { nowUtcMs: NOW, trackIds: [] })).toHaveLength(0);
    await t.context.writeSettings(complianceSettings, { ...complianceSettings.defaults, ...US_LIMITS });
    const [adjustment] = await moduleAdjustments(t.services, MODULES, { nowUtcMs: NOW, trackIds: [] });
    expect(adjustment?.historyMs).toBe(180 * 60_000);
    await t.services.settings.save("modules", { enabled: ["analytics"] });
    expect(await moduleAdjustments(t.services, MODULES, { nowUtcMs: NOW, trackIds: [] })).toHaveLength(0);
  });

  it("reports what played, with rights details, listeners and hours, a page at a time", async () => {
    const t = await station();
    const at = 100 * 86_400_000;
    const played = (startedAtUtcMs: number) => ({ startedAtUtcMs, trackId: TRACK, title: "Song", artist: "Band", durationMs: 1000, isJingle: false, djName: null });
    await new SqlPlayHistoryStore(t.db).record("default", [played(at), played(at + 60_000), played(at + 120_000)], 0);
    await recordBeat(t.db, { channelId: "default", area: "Europe", offsetHours: 1, periodSeconds: 3_600 }, at, 90);
    await saveRights(t.db, TRACK, { isrc: "FRZ039800212", label: "Label" });
    const first = await playsPage(t.context, "default", at, at + 3_600_000, 2);
    expect(first.plays).toHaveLength(2);
    expect(first.plays[0]).toMatchObject({ startedAtUtcMs: at + 120_000, album: "Record", isrc: "FRZ039800212", label: "Label", listeners: 1 });
    const rest = await playsPage(t.context, "default", at, first.next ?? 0, 2);
    expect(rest).toMatchObject({ next: null });
    expect(rest.plays.map((play) => play.startedAtUtcMs)).toEqual([at]);
    expect(await tuningHours(t.context, "default", at, at + 3_600_000)).toBe(1);
  });

  it("leaves jingles out of the play report", async () => {
    const t = await station();
    const at = 100 * 86_400_000;
    const played = (startedAtUtcMs: number, title: string, isJingle: boolean) => ({ startedAtUtcMs, trackId: TRACK, title, artist: "Band", durationMs: 1000, isJingle, djName: null });
    await new SqlPlayHistoryStore(t.db).record("default", [played(at, "Song", false), played(at + 60_000, "Station ident", true)], 0);
    const report = await playsPage(t.context, "default", at, at + 3_600_000, 10);
    expect(report.plays.map((play) => play.title)).toEqual(["Song"]);
  });

  it("counts the listeners of the period a play started in", () => {
    const points = [{ startUtcMs: 0, seconds: 10, listeners: 3 }];
    expect([listenersAt(points, 9_999), listenersAt(points, 10_000)]).toEqual([3, 0]);
  });
});

describe("report files", () => {
  const play: Play = { startedAtUtcMs: 0, title: '=cmd, "x"', artist: "Beyoncé ^|", album: "A", durationMs: 2_000, isrc: "", label: "L", listeners: 2, djName: "" };
  const sender: Sender = { serviceName: "Radio", contactName: "C", streetAddress: "S", cityStateZip: "Z", phone: "1", email: "a@b.c", category: "A" };

  it("writes the listening hours of the period, up to the moment the file was made", () => {
    const period = { fromMs: Date.UTC(2026, 11, 1), toMs: Date.UTC(2027, 0, 1), madeAtMs: Date.UTC(2026, 11, 23, 12) };
    expect(athFile(12.345, period)).toBe("From (UTC),To (UTC),Aggregate Tuning Hours\r\n2026-12-01T00:00:00.000Z,2026-12-23T12:00:00.000Z,12.35\r\n");
    expect(athFile(null, period)).toContain("12:00:00.000Z,\r\n");
  });

  it("cannot make a spreadsheet run a formula", () => {
    expect(csvFile([play])).toContain(`"'=cmd, ""x"""`);
    expect(tsvFile([play])).toContain(`'=cmd, "x"`);
  });

  it("writes SoundExchange's 14 header rows, then one row per recording in plain letters", () => {
    const lines = soundExchangeFile([play, play], sender, { fromMs: Date.UTC(2026, 0, 1, 12), toMs: Date.UTC(2026, 0, 31, 12), madeAtMs: Date.UTC(2026, 1, 1, 12) }).split("\r\n");
    expect(lines.slice(9, 13)).toEqual(["1", "^", "|", ""]);
    expect(lines[13]?.startsWith("NAME_OF_SERVICE|")).toBe(true);
    expect(lines[14]).toBe(`^Radio^|^A^|^Beyonce  ^|^=cmd, "x"^|^^|^A^|^L^|4`);
  });
});

describe("a track off the air and song requests", () => {
  it("cannot be asked for, listed or queued", async () => {
    const services = makeServices();
    const db = services.usage.database;
    await applyMigrations(db, moduleMigrations(SERVER_MODULES));
    await db.execute("INSERT INTO stored_objects (id, target_id, object_key, size_bytes, content_type, created_at_utc_ms) VALUES ('o', 't', 'k', 1, 'audio/mpeg', 1)").catch(() => undefined);
    await db.execute(
      `INSERT INTO tracks (id, stored_object_id, title, artist, album, artist_key, album_key, duration_ms, is_jingle, allow_loop_mix, created_at_utc_ms) VALUES ('t', 'o', 'Song', '', '', '', '', 1000, 0, 0, 1)`,
    );
    await db.execute("INSERT INTO playlists (id, name, mode, weight, enabled, jingle_mode, created_at_utc_ms) VALUES ('p', 'P', 'general', 1, 1, 0, 1)");
    await db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('p', 't', 1)");
    await db.execute("INSERT INTO requests_playlists (playlist_id) VALUES ('p')");
    await db.execute("INSERT INTO requests_requests (id, channel_id, track_id, sender, status, at_utc_ms) VALUES ('r', 'default', 't', 's', 'waiting', 100)");
    const rules = { waitingHours: 24, maxWaiting: 10 };
    expect(await openSongs(db, "", null, 10)).toHaveLength(1);
    await db.execute("UPDATE tracks SET blocked = 1");
    expect(await openSongs(db, "", null, 10)).toHaveLength(0);
    expect(await anyOpen(db)).toBe(false);
    expect(await waiting(db, "default", rules, 200)).toHaveLength(0);
    expect(await claim(db, "r", "queued")).toBeNull();
    expect(await claim(db, "r", "removed")).not.toBeNull();
  });
});

describe("blocking countries", () => {
  const from = (headers: Record<string, string>, cf?: unknown) => Object.assign(new Request(ORIGIN, { headers }), cf === undefined ? {} : { cf });
  const rules = { blockedCountryCodes: "de, FR", countryHeaderName: "x-country" };

  it("reads the host's country first, then the named header, and never refuses the unknown", () => {
    expect(countryOf(from({ "x-country": "de" }, { country: "US" }), "x-country")).toBe("US");
    expect(countryOf(from({ "x-country": "de" }), "x-country")).toBe("DE");
    expect(countryOf(from({}), "not a header")).toBeNull();
    expect(isBlocked(from({ "x-country": "fr" }), rules)).toBe(true);
    expect(isBlocked(from({}), rules)).toBe(false);
    expect(isBlocked(from({ "x-country": "fr" }), { ...rules, blockedCountryCodes: "" })).toBe(false);
  });

  it("refuses the listening routes there, only while the module is on", async () => {
    const t = await station();
    await t.context.writeSettings(complianceSettings, { ...complianceSettings.defaults, ...rules });
    const ask = () => t.app.request(`${ORIGIN}/api/timeline`, { headers: { "x-country": "DE" } });
    expect((await ask()).status).toBe(403);
    // A caller hears the show in the voice room, so calling in is refused there too.
    const call = await t.app.request(`${ORIGIN}/api/modules/call-ins/join`, { method: "POST", headers: { "x-country": "DE", "content-type": "application/json" }, body: "{}" });
    expect(call.status).toBe(403);
    expect((await t.app.request(`${ORIGIN}/api/health`, { headers: { "x-country": "DE" } })).status).toBe(200);
    await t.services.settings.save("modules", { enabled: [] });
    expect((await ask()).status).not.toBe(403);
  });
});

describe("complaints, contact and the consent question", () => {
  it("lets caches keep the contact as long as the admin says", async () => {
    const t = await station();
    const cached = async (contactCacheSeconds: number) => {
      await t.context.writeSettings(complianceSettings, { ...complianceSettings.defaults, contactCacheSeconds });
      return (await t.app.request(`${ORIGIN}/api/modules/compliance/public-info`)).headers.get("cache-control");
    };
    expect(await cached(20)).toBe("public, max-age=20");
    expect(await cached(0)).toBe("no-store");
  });

  it("counts business days past a weekend", () => {
    // 2026-12-18 is a Friday.
    expect([addBusinessDays("2026-12-18", 1), addBusinessDays("2026-12-18", 10)]).toEqual(["2026-12-21", "2027-01-01"]);
  });

  it("names what to type in the blocked countries field", () => {
    expect(labelOf("blockedCountryCodes")).toContain("two-letter codes");
  });

  it("keeps complaints to admins and shows the contact to everyone", async () => {
    const t = await station();
    expect((await t.app.request(`${ORIGIN}/api/modules/compliance/claims`)).status).toBe(401);
    await t.context.writeSettings(complianceSettings, { ...complianceSettings.defaults, copyrightContact: " legal@example.org " });
    const reply = await t.app.request(`${ORIGIN}/api/modules/compliance/public-info`);
    expect(await reply.json()).toEqual({ ok: true, contact: "legal@example.org" });
  });

  it("asks only for a module that says it needs consent", () => {
    expect(unanswered([complianceClientModule], () => false)).toEqual([]);
    const asking = { ...complianceClientModule, consent: "May we?" };
    expect(unanswered([asking], () => false)).toEqual([{ id: "compliance", text: "May we?" }]);
    expect(unanswered([asking], () => true)).toEqual([]);
  });
});
