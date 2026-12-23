import { describe, expect, it } from "vitest";
import { accentIsReadable } from "../../platform/settings/lookGroups";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";

function build() {
  const app = createApp(makeServices(), parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const admin = async () => (await call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD })).headers.get("set-cookie")?.split(";")[0] ?? "";
  return { call, admin };
}
const BLOCKS = ["live", "nowPlaying", "upNext", "recent", "links"].map((id) => ({ id, enabled: true }));

describe("appearance settings", () => {
  it("starts green with the system theme, readable by anyone", async () => {
    const t = build();
    const body = await (await t.call("GET", "/api/station-settings", undefined)).json<{ settings: { appearance: unknown } }>();
    expect(body.settings.appearance).toEqual({ accentHue: 135, accentChroma: 0.165, themeDefault: "system", typePreset: "standard" });
  });

  it("saves a new accent and theme, and refuses values outside the bounds or an unknown theme", async () => {
    const t = build();
    const admin = await t.admin();
    const put = (body: unknown) => t.call("PUT", "/api/admin/settings/appearance", admin, body);
    expect((await put({ accentHue: 250, accentChroma: 0.12, themeDefault: "dark", typePreset: "plain" })).status).toBe(200);
    for (const bad of [{ accentHue: 361 }, { accentHue: -1 }, { accentChroma: 0.171 }, { accentChroma: -0.01 }, { themeDefault: "sepia" }, { extra: 1 }]) {
      expect((await put({ accentHue: 150, accentChroma: 0.165, themeDefault: "system", typePreset: "standard", ...bad })).status).toBe(400);
    }
    expect((await put({ accentHue: 0, accentChroma: 0, themeDefault: "light", typePreset: "plain" })).status).toBe(200);
    expect((await put({ accentHue: 360, accentChroma: 0.17, themeDefault: "system", typePreset: "standard" })).status).toBe(200);
  });
});

describe("the accent readability rule", () => {
  it("accepts every hue at the strengths the picker allows, and refuses a colour whose label cannot be read", () => {
    for (let hue = 0; hue <= 360; hue += 10) {
      expect(accentIsReadable(hue, 0.17)).toBe(true);
      expect(accentIsReadable(hue, 0)).toBe(true);
    }
    // Far outside what the picker allows, the maths does say no, so the rule is not a stub.
    expect([0, 90, 180, 270].some((hue) => !accentIsReadable(hue, 0.4))).toBe(true);
  });

  it("refuses values that are not plain numbers", async () => {
    const t = build();
    const admin = await t.admin();
    for (const bad of [{ accentHue: "150" }, { accentChroma: null }, { accentHue: 1e400 }]) {
      expect((await t.call("PUT", "/api/admin/settings/appearance", admin, { accentHue: 150, accentChroma: 0.165, themeDefault: "system", typePreset: "standard", ...bad })).status).toBe(400);
    }
  });
});

describe("homepage settings", () => {
  it("starts with every block on in the spec's order and no links", async () => {
    const t = build();
    const body = await (await t.call("GET", "/api/station-settings", undefined)).json<{ settings: { homepage: unknown } }>();
    expect(body.settings.homepage).toEqual({ blocks: BLOCKS, links: [] });
  });

  it("saves a new order, a switched-off block and links, and refuses anything that is not a whole list", async () => {
    const t = build();
    const admin = await t.admin();
    const put = (body: unknown) => t.call("PUT", "/api/admin/settings/homepage", admin, body);
    const reordered = [BLOCKS[1], { ...BLOCKS[0], enabled: false }, ...BLOCKS.slice(2)];
    expect((await put({ blocks: reordered, links: [{ label: " About ", url: "https://example.org/about" }] })).status).toBe(200);
    const read = await (await t.call("GET", "/api/admin/settings/homepage", admin)).json<{ settings: { blocks: unknown; links: unknown } }>();
    expect(read.settings).toEqual({ blocks: reordered, links: [{ label: "About", url: "https://example.org/about" }] });
    const bad: unknown[] = [
      { blocks: BLOCKS.slice(1), links: [] },
      { blocks: [...BLOCKS, BLOCKS[0]], links: [] },
      { blocks: [BLOCKS[0], BLOCKS[0], ...BLOCKS.slice(2)], links: [] },
      { blocks: [{ id: "ads", enabled: true }, ...BLOCKS.slice(1)], links: [] },
      { blocks: BLOCKS, links: [{ label: "", url: "https://example.org" }] },
      { blocks: BLOCKS, links: [{ label: "x".repeat(61), url: "https://example.org" }] },
      { blocks: BLOCKS, links: [{ label: "Bad", url: "javascript:alert(1)" }] },
      { blocks: BLOCKS, links: [{ label: "Bad", url: "ftp://example.org" }] },
      { blocks: BLOCKS, links: [{ label: "Bad", url: "not a url" }] },
      { blocks: BLOCKS, links: [{ label: "Bad", url: `https://example.org/${"a".repeat(300)}` }] },
      { blocks: BLOCKS, links: Array.from({ length: 13 }, (_, i) => ({ label: `L${i}`, url: "https://example.org" })) },
      { blocks: BLOCKS, links: [{ label: "A", url: "https://example.org", extra: 1 }] },
    ];
    for (const body of bad) expect((await put(body)).status).toBe(400);
    expect((await put({ blocks: BLOCKS, links: Array.from({ length: 12 }, (_, i) => ({ label: `L${i}`, url: "http://example.org" })) })).status).toBe(200);
  });

  it("only a site-wide admin may save", async () => {
    const t = build();
    const admin = await t.admin();
    await t.call("POST", "/api/admin/users", admin, { username: "anna", password: PASSWORD, role: "dj" });
    const dj = (await t.call("POST", "/api/auth/sign-in", undefined, { username: "anna", password: PASSWORD })).headers.get("set-cookie")?.split(";")[0] ?? "";
    expect((await t.call("PUT", "/api/admin/settings/homepage", dj, { blocks: BLOCKS, links: [] })).status).toBe(403);
    expect((await t.call("PUT", "/api/admin/settings/appearance", undefined, {})).status).toBe(401);
  });
});

describe("listener voice settings", () => {
  it("are part of the public read, with the seeds, and are saved within their bounds", async () => {
    const t = build();
    const body = await (await t.call("GET", "/api/station-settings", undefined)).json<{ settings: { listenerVoice: Record<string, number> } }>();
    expect(body.settings.listenerVoice).toMatchObject({ heartbeatIntervalMs: 60_000, recheckMs: 60_000 });
    const admin = await t.admin();
    const put = (patch: object) => t.call("PUT", "/api/admin/settings/listenerVoice", admin, { ...body.settings.listenerVoice, ...patch });
    expect((await put({ heartbeatIntervalMs: 30_000 })).status).toBe(200);
    expect((await put({ heartbeatIntervalMs: 5 })).status).toBe(400);
    expect((await put({ retryBaseMs: 90_000, retryMaxMs: 1_000 })).status).toBe(400);
  });
});
