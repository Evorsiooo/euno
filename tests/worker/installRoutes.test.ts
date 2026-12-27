import { describe, expect, it, vi } from "vitest";
import { UPDATES_GROUP } from "../../platform/settings/updatesGroup";
import { closedToModules } from "../../worker/moduleApi";
import { makeConnectionsAdmin } from "../../worker/connections";
import { b64 } from "./support/fakeSourceHost";
import { adminCookie, build, cookieOf, PASSWORD, SESSION } from "./support/uploadRig";

const manifest = { path: "manifest.ts", content: b64('export default { id: "clock", version: "1" };') };
const module = { folder: "clock", files: [manifest] };
const key = (t: ReturnType<typeof build>) =>
  makeConnectionsAdmin(t.db, SESSION, () => undefined).save("stationRepository", { EUNO_STATION_REPOSITORY: "me/radio", EUNO_STATION_KEY: "very-private-key" });

describe("install routes", () => {
  it("are for admins only", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "deejay", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "deejay", password: PASSWORD }));
    for (const [method, path, body] of [
      ["GET", "/api/admin/install", undefined],
      ["POST", "/api/admin/install/update", { currentPassword: PASSWORD, version: "1.0.0", repository: "a/b" }],
      ["POST", "/api/admin/install/module", { currentPassword: PASSWORD, ...module }],
      ["POST", "/api/admin/install/step", {}],
      ["POST", "/api/admin/install/cancel", {}],
    ] as const) {
      expect((await t.call(method, path, undefined, body)).status, path).toBe(401);
      expect((await t.call(method, path, dj, body)).status, path).toBe(403);
    }
  });

  it("is off until a key is saved", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect(await (await t.call("GET", "/api/admin/install", admin)).json()).toMatchObject({ kind: null, job: null });
    expect((await t.call("POST", "/api/admin/install/module", admin, { currentPassword: PASSWORD, ...module })).status).toBe(503);
  });

  it("asks for the password every time, and never shows the key", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect(await key(t)).toBe("saved");
    const answer = await (await t.call("GET", "/api/admin/install", admin)).text();
    expect(answer).toContain('"kind":"github"');
    expect(answer).not.toContain("very-private-key");
    expect((await t.call("POST", "/api/admin/install/module", admin, { currentPassword: "wrong password", ...module })).status).toBe(403);
    const started = await t.call("POST", "/api/admin/install/module", admin, { currentPassword: PASSWORD, ...module });
    expect(await started.json()).toMatchObject({ job: { kind: "module", target: "clock", stage: "preparing" } });
    expect((await t.call("POST", "/api/admin/install/module", admin, { currentPassword: PASSWORD, ...module })).status).toBe(409);
    expect((await t.call("POST", "/api/admin/install/cancel", admin, {})).status).toBe(200);
    expect(await (await t.call("GET", "/api/admin/audit", admin)).text()).toContain("install.module");
  });

  it("sets the host's timer, and the timer alone moves the install on until it ends", async () => {
    const times: number[] = [];
    let task: () => Promise<number | null> = () => Promise.resolve(null);
    const t = build({ later: { in: (seconds) => Promise.resolve(void times.push(seconds)), runs: (next) => void (task = next) } });
    const admin = await adminCookie(t);
    await key(t);
    // Nothing under way: nothing to do, and nothing to do again.
    expect(await task()).toBeNull();
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("{}", { status: 401 })));
    try {
      await t.call("POST", "/api/admin/install/module", admin, { currentPassword: PASSWORD, ...module });
      expect(times).toEqual([5]);
      expect(await task()).toBeNull();
      expect(await (await t.call("GET", "/api/admin/install", admin)).json()).toMatchObject({ job: { stage: "failed", reason: "refused" } });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("waits longer after each step that cannot run, and in the end leaves it to the open page", async () => {
    let task: () => Promise<number | null> = () => Promise.resolve(null);
    const t = build({ later: { in: () => Promise.resolve(), runs: (next) => void (task = next) } });
    await adminCookie(t);
    await key(t);
    vi.spyOn(t.db, "query").mockRejectedValue(new Error("away"));
    const waits: (number | null)[] = [];
    do waits.push(await task());
    while (waits.at(-1) !== null && waits.length < 20);
    vi.restoreAllMocks();
    expect(waits).toEqual([60, 120, 240, 480, 960, null]);
  });

  it("says the check failed, not that the update changed, when GitHub gives no answer", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await key(t);
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("{}", { status: 403 })));
    try {
      const answer = await t.call("POST", "/api/admin/install/update", admin, { currentPassword: PASSWORD, version: "99.0.0", repository: "Evorsiooo/euno" });
      expect(answer.status).toBe(409);
      expect(await answer.json()).toMatchObject({ error: { code: "UNCHECKED" } });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses a module with unsafe file or folder names", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await key(t);
    const send = (body: object) => t.call("POST", "/api/admin/install/module", admin, { currentPassword: PASSWORD, ...body });
    for (const path of ["../x.ts", "a/../../x.ts", ".github/workflows/x.yml", "/abs.ts", "a\\b.ts"]) {
      expect((await send({ folder: "clock", files: [manifest, { path, content: "" }] })).status, path).toBe(400);
    }
  });

  it("refuses a folder that is not a module's", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await key(t);
    const send = (body: object) => t.call("POST", "/api/admin/install/module", admin, { currentPassword: PASSWORD, ...body });
    for (const folder of ["_template", "../modules", "Clock", ""]) expect((await send({ folder, files: [manifest] })).status, folder).toBe(400);
    expect((await send({ folder: "other", files: [manifest] })).status).toBe(400);
    expect((await send({ folder: "clock", files: [{ path: "a.ts", content: "" }] })).status).toBe(400);
  });

  it("takes a module larger than other requests may be, from a signed-in caller only", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await key(t);
    const send = (body: object) => t.call("POST", "/api/admin/install/module", admin, { currentPassword: PASSWORD, ...body });
    // Above the usual 64 KiB cap, inside the module's own.
    expect((await send({ folder: "clock", files: [manifest, { path: "big.ts", content: Buffer.alloc(200_000, "a").toString("base64") }] })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/install/module", undefined, { files: "x".repeat(100_000) })).status).toBe(401);
  });

  it("installs only the update the page showed", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await key(t);
    await t.services.settings.save("updates", { ...UPDATES_GROUP.defaults, checkEnabled: false });
    expect((await t.call("POST", "/api/admin/install/update", admin, { currentPassword: PASSWORD, version: "9.9.9", repository: "Evorsiooo/euno" })).status).toBe(409);
  });

  it("is closed to modules, as is the setting that says where updates come from", () => {
    for (const path of ["/api/admin/install/update", "/api/admin/install/module", "/api/admin/install/step"]) expect(closedToModules("POST", path)).toBe(true);
    expect(closedToModules("POST", "/api/admin/settings/updates")).toBe(true);
  });
});
