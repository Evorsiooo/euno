import { describe, expect, it } from "vitest";
import { adminCookie, build } from "./support/library";

describe("preview address", () => {
  const path = (id: string) => `/api/admin/library/preview?id=${id}`;

  it("gives an admin the address of the track's audio, uncached", async () => {
    const t = build();
    const cookie = await adminCookie(t);
    const id = await t.track(1);
    const res = await t.call("GET", path(id), cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({ ok: true, url: "https://files.test/main/audio/obj-1" });
  });

  it("refuses a visitor, an unknown track and a malformed id", async () => {
    const t = build();
    const cookie = await adminCookie(t);
    const id = await t.track(1);
    expect((await t.call("GET", path(id), undefined)).status).toBe(401);
    expect((await t.call("GET", path("00000000-0000-0000-0000-000000000099"), cookie)).status).toBe(404);
    expect((await t.call("GET", path("nope"), cookie)).status).toBe(400);
  });

  it("answers unavailable without storage or without a public address", async () => {
    const bare = build(false);
    const bareCookie = await adminCookie(bare);
    expect((await bare.call("GET", path(await bare.track(1)), bareCookie)).status).toBe(503);
    const t = build();
    const cookie = await adminCookie(t);
    const id = await t.track(1);
    t.failPublicUrls();
    expect((await t.call("GET", path(id), cookie)).status).toBe(503);
  });
});
