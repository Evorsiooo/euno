import { describe, expect, it } from "vitest";
import { pageFromAnswer } from "../../modules/reports/model/api";
import { reportsServerModule } from "../../modules/reports/server";
import { reportsSettings } from "../../modules/reports/server/settings";
import { reportsClientModule } from "../../modules/reports/ui";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { moduleMigrations } from "../../worker/modules";
import { makeServices } from "../worker/support/services";

const ORIGIN = "https://euno.test";
const SESSION = "euno-session-secret-0123456789abcdef";
const BROWSER = "11111111-2222-3333-4444-555555555555";

async function station() {
  let address = "203.0.113.7";
  const services = makeServices({ clientAddress: () => address });
  const db = services.usage.database;
  await applyMigrations(db, moduleMigrations([reportsServerModule]));
  await services.settings.save("modules", { enabled: ["reports"] });
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: "setup-code-123456" }), [reportsServerModule]);
  const post = (path: string, body: unknown, cookie = "") =>
    app.request(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, cookie }, body: JSON.stringify(body) });
  const admin = (await post("/api/auth/setup", { setupCode: "setup-code-123456", username: "owner", password: "a long enough password" })).headers.get("set-cookie")?.split(";")[0] ?? "";
  const send = (over: object = {}) => post("/api/modules/reports/send", { reason: "sound", note: "crackles", trackId: null, replayId: null, browser: BROWSER, ...over });
  const list = async (done = "0", before?: string) => {
    const query = before === undefined ? `done=${done}` : `done=${done}&before=${encodeURIComponent(before)}`;
    const page = pageFromAnswer(await (await app.request(`${ORIGIN}/api/modules/reports/list?${query}`, { headers: { cookie: admin } })).json());
    if (page === null) throw new Error("no page");
    return page;
  };
  return { services, db, post, send, list, admin, from: (next: string) => (address = next) };
}

describe("reports", () => {
  it("takes a report, names what was playing, and lets only the admin read it", async () => {
    const t = await station();
    await t.db.execute(
      "INSERT INTO tracks (id, stored_object_id, title, artist, album, artist_key, album_key, duration_ms, is_jingle, created_at_utc_ms) VALUES ('t1', 'o1', 'Night Bus', 'The Owls', '', 'the owls', '', 1000, 0, 0)",
    );
    expect((await t.send({ trackId: "t1" })).status).toBe(200);
    expect((await t.list()).rows).toMatchObject([{ reason: "sound", note: "crackles", subject: "Night Bus by The Owls", done: false, muted: false }]);
    const anonymous = await t.post("/api/modules/reports/done", { id: "x", done: true });
    expect(anonymous.status).toBe(401);
  });

  it("moves a report to Done and back", async () => {
    const t = await station();
    await t.send();
    const [row] = (await t.list()).rows;
    expect((await t.post("/api/modules/reports/done", { id: row?.id, done: true }, t.admin)).status).toBe(200);
    expect((await t.list()).rows).toEqual([]);
    expect((await t.list("1")).rows).toHaveLength(1);
    expect((await t.post("/api/modules/reports/done", { id: "gone", done: true }, t.admin)).status).toBe(404);
  });

  it("drops what a muted sender sends, by their browser or their address, without telling them", async () => {
    const t = await station();
    await t.send();
    const [row] = (await t.list()).rows;
    await t.post("/api/modules/reports/mute", { id: row?.id, muted: true }, t.admin);
    t.from("198.51.100.4");
    expect((await t.send()).status).toBe(200);
    t.from("203.0.113.7");
    expect((await t.send({ browser: "99999999-2222-3333-4444-555555555555" })).status).toBe(200);
    expect((await t.list()).rows).toMatchObject([{ muted: true }]);
    await t.post("/api/modules/reports/mute", { id: row?.id, muted: false }, t.admin);
    await t.send();
    expect((await t.list()).rows).toHaveLength(2);
  });

  it("refuses a note longer than the admin's limit and limits how often one visitor sends", async () => {
    const t = await station();
    await t.services.settings.write(reportsSettings, { ...reportsSettings.defaults, noteMaxLength: 50, send: { maxRequests: 5, windowSeconds: 600 } });
    expect((await t.send({ note: "x".repeat(51) })).status).toBe(400);
    for (let i = 0; i < 4; i += 1) expect((await t.send()).status).toBe(200);
    expect((await t.send()).status).toBe(429);
  });

  it("keeps no more than the cap, keeping unanswered ones first, and pages the list", async () => {
    const t = await station();
    await t.services.settings.write(reportsSettings, { ...reportsSettings.defaults, maxKept: 10, pageSize: 10, send: { maxRequests: 100, windowSeconds: 600 } });
    for (let i = 0; i < 12; i += 1) await t.send({ note: `n${i}` });
    const page = await t.list();
    expect(page.rows).toHaveLength(10);
    expect(page.next).toBeNull();
    await t.db.execute("INSERT INTO reports_items (id, created_ms, reason, note, subject, sender, browser) VALUES ('old', 1, 'mix', '', '', 's', 'b')");
    const paged = await t.list();
    expect((await t.list("0", paged.next ?? "")).rows).toMatchObject([{ id: "old" }]);
  });

  it("has a component for every slot", async () => {
    for (const slot of reportsClientModule.manifest.uiSlots) expect(await reportsClientModule.components[slot.componentId]?.()).toBeTypeOf("function");
  });
});
