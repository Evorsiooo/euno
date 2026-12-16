import { describe, expect, it } from "vitest";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

/**
 * Cross-origin sign-in (ADR 0004 decision 4): another site hands a visitor a signed token and Euno trusts the role in it, with
 * no local account. These go through the whole app, so every route's own rules apply to a token as they do to a cookie.
 */
const SESSION = "euno-session-secret-0123456789abcdef";
const SSO_SECRET = "euno-cross-origin-sso-0123456789abcdef";

const b64 = (v: string | Uint8Array): string =>
  btoa(typeof v === "string" ? v : String.fromCharCode(...v)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function token(claims: Record<string, unknown> = {}, secret = SSO_SECRET): Promise<string> {
  const now = Math.trunc(Date.now() / 1_000);
  const input = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(
    JSON.stringify({ iss: "euno", aud: "euno-api", sub: "site-admin-1", role: "admin", channels: "all", iat: now - 5, nbf: now - 5, exp: now + 300, ...claims }),
  )}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${input}.${b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input))))}`;
}

function build(withSso = true) {
  const app = createApp(makeServices(), parseAppConfig({ SESSION_SECRET: SESSION, ...(withSso ? { CROSS_ORIGIN_SSO_SECRET: SSO_SECRET } : {}) }));
  return (method: string, path: string, bearer: string | null, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

describe("cross-origin sign-in through the whole app", () => {
  it("a token for an admin passes the admin routes, and the session read says who it is without a local name", async () => {
    const call = build();
    const admin = await token();
    expect((await call("GET", "/api/admin/users", admin)).status).toBe(200);
    expect((await call("GET", "/api/admin/audit", admin)).status).toBe(200);
    const session = await (await call("GET", "/api/auth/session", admin)).json<{ user: { username: string | null; role: string } }>();
    expect(session.user).toEqual({ username: null, role: "admin" });
  });

  it("the role in the token decides: a DJ or listener token is refused on admin routes, a channel-limited admin on site-wide ones", async () => {
    const call = build();
    for (const claims of [{ role: "dj", channels: ["default"] }, { role: "listener", channels: ["default"] }, { role: "admin", channels: ["default"] }]) {
      const t = await token(claims);
      expect((await call("GET", "/api/admin/users", t)).status).toBe(403);
      expect((await call("PUT", "/api/admin/settings/station", t, { name: "X", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 })).status).toBe(403);
    }
  });

  it("a DJ or listener token is accepted on the session read with its own role", async () => {
    const call = build();
    for (const role of ["dj", "listener"]) {
      const res = await call("GET", "/api/auth/session", await token({ role, channels: ["default"] }));
      expect(res.status).toBe(200);
      expect((await res.json<{ user: { role: string } }>()).user.role).toBe(role);
    }
  });

  it("refuses a token that is expired, not yet valid, for another issuer or audience, signed with another secret, or of another kind", async () => {
    const call = build();
    const now = Math.trunc(Date.now() / 1_000);
    const bad = [
      await token({ exp: now - 3600, iat: now - 7200, nbf: now - 7200 }),
      await token({ nbf: now + 3600, exp: now + 7200 }),
      await token({ iss: "someone-else" }),
      await token({ aud: "another-api" }),
      await token({}, "another-secret-0123456789abcdefghij"),
      await token({ role: "owner" }),
      await token({ sub: "" }),
      "not.a.token",
      "",
    ];
    for (const t of bad) expect((await call("GET", "/api/admin/users", t)).status).toBe(401);
  });

  it("does nothing when no SSO secret is set, and a stolen token cannot be changed after signing", async () => {
    const t = await token();
    expect((await build(false)("GET", "/api/admin/users", t)).status).toBe(401);
    const [h, , s] = t.split(".");
    const forged = `${h}.${b64(JSON.stringify({ iss: "euno", aud: "euno-api", sub: "x", role: "admin", channels: "all", iat: 1, exp: 9_999_999_999 }))}.${s}`;
    expect((await build()("GET", "/api/admin/users", forged)).status).toBe(401);
  });

  it("an admin from another site can change settings, and the audit log shows a neutral name for them", async () => {
    const call = build();
    const admin = await token();
    const station = { name: "Radio Remote", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 };
    expect((await call("PUT", "/api/admin/settings/station", admin, station)).status).toBe(200);
    const log = await (await call("GET", "/api/admin/audit", admin)).json<{ entries: { actor: string; action: string }[] }>();
    expect(log.entries[0]).toEqual(expect.objectContaining({ actor: "Signed in from another site", action: "settings.save" }));
  });

  it("an admin from another site has no local password to change", async () => {
    const call = build();
    const admin = await token();
    const res = await call("POST", "/api/auth/change-password", admin, { currentPassword: "a long enough password", newPassword: "another long password" });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("CHANGE_FAILED");
  });
});
