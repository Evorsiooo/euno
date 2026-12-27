import { describe, expect, it } from "vitest";
import { imageKindOf, imageObjectKey } from "../../core";
import { adminCookie, build, cookieOf, hashOf, NOT_AUDIO, PASSWORD, type Built, finish, MP3, meta, send, start } from "./support/uploadRig";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2]);
const show = { title: "Morning Show", description: "", djIds: [], startDate: "2026-03-02", startTime: "08:00", durationMinutes: 60, repeat: "weekly", untilDate: null, skipDates: [] };

type Start = { status: string; reason?: string; uploadId?: string; uploadUrl?: string; contentType?: string };
const count = async (t: Built, table: string) => (await t.db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0]?.n;

async function newShow(t: Built, cookie: string, extra: object = {}): Promise<string> {
  return (await (await t.call("POST", "/api/admin/schedule/save", cookie, { ...show, ...extra })).json<{ id: string }>()).id;
}
async function begin(t: Built, cookie: string, hash: string, bytes: Uint8Array): Promise<Start> {
  return (await t.call("POST", "/api/admin/images/start", cookie, { ownerKind: "show", hash, bytes: bytes.length, contentType: "image/png" })).json<Start>();
}
const put = (t: Built, file: Start, bytes: Uint8Array) => t.storage.putFromPresignedUrl(file.uploadUrl!, bytes, "image/png");
const attach = (t: Built, cookie: string, ownerId: string, hash: string, uploadId?: string) =>
  t.call("POST", "/api/admin/images/attach", cookie, { ownerKind: "show", ownerId, hash, ...(uploadId === undefined ? {} : { uploadId }) });
const artwork = async (t: Built, cookie: string) => (await (await t.call("GET", "/api/admin/schedule", cookie)).json<{ shows: { id: string; artworkUrl: string | null }[] }>()).shows;

async function upload(t: Built, cookie: string, showId: string, n: number): Promise<Response> {
  const file = await begin(t, cookie, hashOf(n), PNG);
  await put(t, file, PNG);
  return attach(t, cookie, showId, hashOf(n), file.uploadId);
}

describe("Picture routes", () => {
  it("knows a picture by its first bytes", () => {
    expect(imageKindOf(PNG)).toBe("png");
    expect(imageKindOf(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(imageKindOf(new TextEncoder().encode("RIFF0000WEBP"))).toBe("webp");
    expect(imageKindOf(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });

  it("puts artwork on a show and shows it to admins and visitors", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await newShow(t, admin, { startDate: new Date().toISOString().slice(0, 10) });
    const res = await upload(t, admin, id, 1);
    expect(res.status).toBe(200);
    const url = (await res.json<{ url: string }>()).url;
    expect(url).toContain(imageObjectKey(hashOf(1), "png"));
    expect((await artwork(t, admin))[0]?.artworkUrl).toBe(url);
    const pub = await (await t.call("GET", "/api/schedule", undefined)).json<{ shows: { artworkUrl: string | null }[] }>();
    expect(pub.shows[0]?.artworkUrl).toBe(url);
    expect(await count(t, "pending_uploads")).toBe(0);
  });

  it("removes the old file when a picture is replaced, taken away, or its show is deleted", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await newShow(t, admin);
    await upload(t, admin, id, 1);
    await upload(t, admin, id, 2);
    expect(await count(t, "stored_objects")).toBe(1);
    expect(await t.storage.head("main", imageObjectKey(hashOf(1), "png"))).toBeNull();
    expect((await t.call("POST", "/api/admin/images/remove", admin, { ownerKind: "show", ownerId: id })).status).toBe(200);
    expect(await count(t, "stored_objects")).toBe(0);
    await upload(t, admin, id, 3);
    expect((await t.call("POST", "/api/admin/schedule/delete", admin, { id, scope: "all" })).status).toBe(200);
    expect(await count(t, "image_refs")).toBe(0);
    expect(await count(t, "stored_objects")).toBe(0);
  });

  it("stores the same picture once and keeps it while another show uses it", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const first = await newShow(t, admin);
    const second = await newShow(t, admin, { title: "Later", startTime: "10:00" });
    await upload(t, admin, first, 1);
    expect((await begin(t, admin, hashOf(1), PNG)).status).toBe("stored");
    expect((await attach(t, admin, second, hashOf(1))).status).toBe(200);
    await t.call("POST", "/api/admin/images/remove", admin, { ownerKind: "show", ownerId: first });
    expect(await count(t, "stored_objects")).toBe(1);
    expect(await t.storage.head("main", imageObjectKey(hashOf(1), "png"))).not.toBeNull();
  });

  it("refuses a file that is not the picture it claims to be, one over the limit, and an unknown show", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await newShow(t, admin);
    const bad = await begin(t, admin, hashOf(4), NOT_AUDIO);
    await put(t, bad, NOT_AUDIO);
    expect((await attach(t, admin, id, hashOf(4), bad.uploadId)).status).toBe(400);
    const big = await (await t.call("POST", "/api/admin/images/start", admin, { ownerKind: "show", hash: hashOf(5), bytes: 1_000_001, contentType: "image/png" })).json<Start>();
    expect(big).toMatchObject({ status: "refused", reason: "too_big" });
    expect((await attach(t, admin, "00000000-0000-0000-0000-000000000000", hashOf(4), bad.uploadId)).status).toBe(404);
    expect(await count(t, "image_refs")).toBe(0);
  });

  it("gives the station logo's address with the public settings", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const read = async () => (await (await t.call("GET", "/api/station-settings", undefined)).json<{ logoUrl: string | null }>()).logoUrl;
    expect(await read()).toBeNull();
    const file = await (await t.call("POST", "/api/admin/images/start", admin, { ownerKind: "station_logo", hash: hashOf(9), bytes: PNG.length, contentType: "image/png" })).json<Start>();
    await put(t, file, PNG);
    expect((await t.call("POST", "/api/admin/images/attach", admin, { ownerKind: "station_logo", ownerId: "station", hash: hashOf(9), uploadId: file.uploadId })).status).toBe(200);
    expect(await read()).toContain(imageObjectKey(hashOf(9), "png"));
  });

  it("removes a track's cover with the track", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const [audio] = await start(t, admin, [{ hash: hashOf(20), bytes: MP3.length, kind: "mp3" }]);
    await send(t, audio!, MP3);
    const trackId = (await finish(t, admin, [meta(audio!.uploadId!)]))[0]!.trackId!;
    const file = await (await t.call("POST", "/api/admin/images/start", admin, { ownerKind: "track_cover", hash: hashOf(21), bytes: PNG.length, contentType: "image/png" })).json<Start>();
    await put(t, file, PNG);
    expect((await t.call("POST", "/api/admin/images/attach", admin, { ownerKind: "track_cover", ownerId: trackId, hash: hashOf(21), uploadId: file.uploadId })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: [trackId] })).status).toBe(200);
    // In the trash the picture stays, so a restore brings it back.
    expect(await count(t, "image_refs")).toBe(1);
    expect((await t.call("POST", "/api/admin/trash/delete", admin, { ids: [trackId] })).status).toBe(200);
    expect(await count(t, "image_refs")).toBe(0);
    expect(await count(t, "stored_objects")).toBe(0);
  });

  it("is closed to anyone who may not change the schedule", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await t.call("POST", "/api/admin/images/remove", undefined, { ownerKind: "show", ownerId: "x" })).status).toBe(401);
    await t.call("POST", "/api/admin/users", admin, { username: "deejay", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "deejay", password: PASSWORD }));
    for (const ownerKind of ["show", "station_logo", "track_cover"]) {
      expect((await t.call("POST", "/api/admin/images/remove", dj, { ownerKind, ownerId: "x" })).status).toBe(403);
    }
  });

  it("lets anyone signed in set their own profile picture, and nobody else's", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await t.call("POST", "/api/admin/users", admin, { username: "dee", password: PASSWORD, role: "listener" })).status).toBe(200);
    const listener = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "dee", password: PASSWORD }));
    const idOf = async (cookie: string) => (await (await t.call("GET", "/api/auth/session", cookie)).json<{ user: { id: string } }>()).user.id;
    const own = await idOf(listener);
    const started = await (await t.call("POST", "/api/admin/images/start", listener, { ownerKind: "avatar", hash: hashOf(7), bytes: PNG.length, contentType: "image/png" })).json<Start>();
    await put(t, started, PNG);
    const attached = { ownerKind: "avatar", hash: hashOf(7), uploadId: started.uploadId };
    expect((await t.call("POST", "/api/admin/images/attach", listener, { ...attached, ownerId: await idOf(admin) })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/images/attach", admin, { ...attached, ownerId: own })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/images/remove", admin, { ownerKind: "avatar", ownerId: own })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/images/attach", listener, { ...attached, ownerId: own })).status).toBe(200);
    const list = await (await t.call("GET", "/api/admin/users", admin)).json<{ users: { username: string; pictureUrl: string | null }[] }>();
    expect(list.users.find((u) => u.username === "dee")?.pictureUrl).toContain(imageObjectKey(hashOf(7), "png"));
    expect((await t.call("POST", "/api/admin/users/delete", admin, { username: "dee" })).status).toBe(200);
    expect(await count(t, "image_refs")).toBe(0);
  });

  it("lets one account hold only a few profile picture uploads open, so it cannot fill the storage", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const reserve = async (n: number) => (await (await t.call("POST", "/api/admin/images/start", admin, { ownerKind: "avatar", hash: hashOf(n), bytes: PNG.length, contentType: "image/png" })).json<Start>()).status;
    // Sent together, as someone trying to get round the limit would.
    const together = await Promise.all([21, 22, 23, 24, 25, 26, 27].map(reserve));
    expect(together.filter((status) => status === "upload")).toHaveLength(3);
    expect(await reserve(28)).toBe("refused");
    expect(await count(t, "pending_uploads")).toBe(3);
    // Once their links have run out they are dropped, and a new one may be made.
    await t.db.execute("UPDATE pending_uploads SET expires_at_utc_ms = 0");
    expect(await reserve(29)).toBe("upload");
    expect(await count(t, "pending_uploads")).toBe(1);
  });
});
