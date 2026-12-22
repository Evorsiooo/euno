import { describe, expect, it } from "vitest";
import { historyPath, pageFromAnswer } from "../../app/features/history/model/history";
import { SqlPlayHistoryStore } from "../../platform/adapters/history";
import { adminCookie, build, cookieOf, PASSWORD } from "./support/uploadRig";

type Answer = { entries: { title: string; isJingle: boolean; startedAtUtcMs: number }[]; next: number | null };
const play = (startedAtUtcMs: number, title: string, isJingle = false) => ({ startedAtUtcMs, trackId: title, title, artist: "A", durationMs: 1_000, isJingle, djName: null });

describe("play history", () => {
  it("is for admins only", async () => {
    const t = build();
    expect((await t.call("GET", "/api/admin/history", undefined)).status).toBe(401);
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "deejay", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "deejay", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/history", dj)).status).toBe(403);
  });

  it("lists what has started, newest first, with jingles only on request and nothing about the future", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const now = Date.now();
    await new SqlPlayHistoryStore(t.db).record("default", [play(now - 3_000, "first"), play(now - 2_000, "sting", true), play(now - 1_000, "second"), play(now + 600_000, "later")], 0);
    const read = async (path: string) => (await t.call("GET", path, admin)).json<Answer>();
    expect((await read("/api/admin/history")).entries.map((e) => e.title)).toEqual(["second", "first"]);
    expect((await read("/api/admin/history?jingles=1")).entries.map((e) => e.title)).toEqual(["second", "sting", "first"]);
    expect((await read(`/api/admin/history?to=${now - 1_500}`)).entries.map((e) => e.title)).toEqual(["first"]);
    expect((await read(`/api/admin/history?from=${now - 1_500}`)).entries.map((e) => e.title)).toEqual(["second"]);
    expect(pageFromAnswer(await read("/api/admin/history"))?.rows).toHaveLength(2);
  });

  it("shows anyone the latest tracks, without jingles, the future or anything but title, artist and time", async () => {
    const t = build();
    const now = Date.now();
    await new SqlPlayHistoryStore(t.db).record("default", [play(now - 3_000, "first"), play(now - 2_000, "sting", true), play(now - 1_000, "second"), play(now + 600_000, "later")], 0);
    const reply = await t.call("GET", "/api/history/recent", undefined);
    expect(reply.status).toBe(200);
    expect((await reply.json<{ entries: unknown[] }>()).entries).toEqual([
      { startedAtUtcMs: now - 1_000, title: "second", artist: "A" },
      { startedAtUtcMs: now - 3_000, title: "first", artist: "A" },
    ]);
  });

  it("drops entries past retention when new ones are written", async () => {
    const t = build();
    const store = new SqlPlayHistoryStore(t.db);
    await store.record("default", [play(1_000, "old")], 0);
    await store.record("default", [play(5_000, "new")], 2_000);
    const rows = await store.list({ channelId: "default", beforeUtcMs: 10_000, includeJingles: true, limit: 10 });
    expect(rows.map((r) => r.title)).toEqual(["new"]);
  });

  it("builds the request for a day range, including the end day", () => {
    const path = historyPath({ fromDay: "2026-03-01", toDay: "2026-03-01", jingles: true }, null);
    const query = new URLSearchParams(path.split("?")[1]);
    expect(Number(query.get("to")) - Number(query.get("from"))).toBe(86_400_000);
    expect(query.get("jingles")).toBe("1");
  });

  it("drops only the Auto-DJ tracks of a time the desk covered", async () => {
    const t = build();
    await adminCookie(t);
    const store = new SqlPlayHistoryStore(t.db);
    const track = (startedAtUtcMs: number, djName: string | null) => ({ startedAtUtcMs, trackId: "t", title: "T", artist: "", durationMs: 1_000, isJingle: false, djName });
    await store.record("default", [track(1_000, null), track(2_000, null), track(3_000, "Sam"), track(4_000, null)], 0);
    await store.dropUnheard("default", 2_000, 5_000);
    const rows = await store.list({ channelId: "default", beforeUtcMs: 10_000, includeJingles: false, limit: 10 });
    expect(rows.map((row) => row.startedAtUtcMs)).toEqual([3_000, 1_000]);
    // A song that played on past the covered time was heard, and a desk track is listed once.
    await store.record("default", [track(6_000, null)], 0);
    await store.dropUnheard("default", 6_000, 6_500);
    await store.recordHeard("default", { ...track(3_500, "Sam") });
    const after = await store.list({ channelId: "default", beforeUtcMs: 10_000, includeJingles: false, limit: 10 });
    expect(after.map((row) => row.startedAtUtcMs)).toEqual([6_000, 3_000, 1_000]);
  });
});
