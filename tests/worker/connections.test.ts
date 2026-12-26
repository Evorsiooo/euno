import { describe, expect, it, vi } from "vitest";
import { connectedConfig, connectionsRevision, importHostConnections, makeConnectionsAdmin } from "../../worker/connections";
import { createReloading } from "../../worker/reloadingApp";
import { adminCookie, build, cookieOf, PASSWORD } from "./support/uploadRig";

const SECRET = "s".repeat(32);
const DAILY = { DAILY_API_KEY: "daily-very-private" };
const SIGN_IN = { OAUTH_CLIENT_ID: "euno", OAUTH_CLIENT_SECRET: "oauth-very-private", OAUTH_ISSUER: "https://id.example.com" };
const quiet = () => undefined;

const admin = (t: ReturnType<typeof build>, changed: () => void = quiet) => makeConnectionsAdmin(t.db, SECRET, changed);
const view = async (t: ReturnType<typeof build>, id: string) => (await admin(t).list()).find((one) => one.id === id);

describe("outside services set up on the website", () => {
  it("keeps secrets sealed, never shows them, and reads them into the app's settings", async () => {
    const t = build();
    const changed = vi.fn();
    expect(await admin(t, changed).save("signIn", SIGN_IN)).toBe("saved");
    expect(changed).toHaveBeenCalledOnce();
    const [row] = (await t.db.query<{ value_json: string }>("SELECT value_json FROM app_settings WHERE key = 'connection.signIn'")).rows;
    expect(row?.value_json).not.toContain("oauth-very-private");
    expect(JSON.stringify(await admin(t).list())).not.toContain("oauth-very-private");
    expect((await connectedConfig(t.db, SECRET, quiet)).externalSignIn).toMatchObject({ clientId: "euno", clientSecret: "oauth-very-private" });
  });

  it("keeps a secret whose box is left empty, and clears other boxes", async () => {
    const t = build();
    await admin(t).save("signIn", { ...SIGN_IN, OAUTH_LABEL: "Work" });
    expect(await admin(t).save("signIn", { OAUTH_CLIENT_ID: "other", OAUTH_ISSUER: "https://id.example.com" })).toBe("saved");
    expect((await connectedConfig(t.db, SECRET, quiet)).externalSignIn).toMatchObject({ clientId: "other", clientSecret: "oauth-very-private", label: "another account" });
  });

  it.each([
    ["signIn", { OAUTH_CLIENT_ID: "euno" }],
    ["signIn", { ...SIGN_IN, OAUTH_ISSUER: "https://192.168.0.1" }],
    ["signIn", { ...SIGN_IN, OAUTH_ISSUER: "http://id.example.com" }],
    ["siteSignIn", { CROSS_ORIGIN_SSO_SECRET: "short" }],
    ["botCheck", { TURNSTILE_SITE_KEY: "site" }],
    ["voiceLiveKit", { LIVEKIT_URL: "wss://localhost", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s" }],
  ])("refuses %s with %o", async (id, values) => {
    const t = build();
    expect(await admin(t).save(id, values)).toBe("invalid");
  });

  it("leaves out one that another session secret sealed, and says it has to be typed again", async () => {
    const t = build();
    await admin(t).save("voiceDaily", DAILY);
    const log = vi.fn();
    expect((await connectedConfig(t.db, "t".repeat(32), log)).voice).toBeNull();
    expect(log).toHaveBeenCalledOnce();
    expect((await makeConnectionsAdmin(t.db, "t".repeat(32), quiet).list()).find((one) => one.id === "voiceDaily")).toMatchObject({ configured: true, readable: false });
  });

  it("copies an older install's host values once, and does not bring back one removed on the website", async () => {
    const t = build();
    await importHostConnections(DAILY, t.db, SECRET, quiet);
    expect((await connectedConfig(t.db, SECRET, quiet)).voice?.daily?.apiKey).toBe("daily-very-private");
    expect(await admin(t).remove("voiceDaily")).toBe("removed");
    await importHostConnections(DAILY, t.db, SECRET, quiet);
    expect((await view(t, "voiceDaily"))?.configured).toBe(false);
  });

  it("is for admins only, asks for the password again for sign-in, and records the change", async () => {
    const t = build();
    expect((await t.call("GET", "/api/admin/connections", undefined)).status).toBe(401);
    const cookie = await adminCookie(t);
    await t.call("POST", "/api/admin/users", cookie, { username: "deejay", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "deejay", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/connections", dj)).status).toBe(403);
    expect((await t.call("POST", "/api/admin/connections/save", dj, { id: "voiceDaily", values: DAILY })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/connections/save", cookie, { id: "voiceDaily", values: DAILY })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/connections/save", cookie, { id: "signIn", values: SIGN_IN })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/connections/save", cookie, { id: "signIn", values: SIGN_IN, currentPassword: "wrong password" })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/connections/save", cookie, { id: "signIn", values: SIGN_IN, currentPassword: PASSWORD })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/connections/remove", cookie, { id: "signIn" })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/connections/remove", cookie, { id: "signIn", currentPassword: PASSWORD })).status).toBe(200);
    const audit = await (await t.call("GET", "/api/admin/audit", cookie)).text();
    expect(audit).toContain("connection.save");
    expect(audit).toContain("connection.remove");
    expect(audit).not.toContain("very-private");
  });

  it("asks for the secret again when its address changes, so it is never sent somewhere it was not typed for", async () => {
    const t = build();
    const values = { LIVEKIT_URL: "wss://one.example.com", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s3cret" };
    expect(await admin(t).save("voiceLiveKit", values)).toBe("saved");
    expect(await admin(t).save("voiceLiveKit", { ...values, LIVEKIT_URL: "wss://other.example.com", LIVEKIT_API_SECRET: "" })).toBe("invalid");
    expect(await admin(t).save("voiceLiveKit", { ...values, LIVEKIT_API_SECRET: "" })).toBe("saved");
  });

  it("does not copy a stray optional host value, so a full set added later still is", async () => {
    const t = build();
    await importHostConnections({ OAUTH_LABEL: "Work" }, t.db, SECRET, quiet);
    expect((await view(t, "signIn"))?.configured).toBe(false);
    await importHostConnections({ OAUTH_CLIENT_ID: "id", OAUTH_ISSUER: "https://id.example.com" }, t.db, SECRET, quiet);
    expect((await view(t, "signIn"))?.configured).toBe(true);
  });

  it("builds the app again after a change, and keeps the old one when that fails", async () => {
    const t = build();
    let at = 0;
    let fail = false;
    let builds = 0;
    const reloading = await createReloading({
      build: async () => {
        if (fail) throw new Error("no");
        return { revision: await connectionsRevision(t.db), app: ++builds };
      },
      revision: () => connectionsRevision(t.db),
      checkEveryMs: () => Promise.resolve(30_000),
      now: () => at,
      log: quiet,
    });
    await admin(t).save("voiceDaily", DAILY);
    expect(await reloading.current()).toBe(1);
    at = 30_000;
    expect(await reloading.current()).toBe(2);
    await admin(t, () => reloading.changed()).remove("voiceDaily");
    fail = true;
    reloading.changed();
    expect(await reloading.current()).toBe(2);
    fail = false;
    reloading.changed();
    expect(await reloading.current()).toBe(3);
  });
});
