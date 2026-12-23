import { describe, expect, it } from "vitest";
import { answerFrom } from "../../modules/chat/model/api";
import { nextLookMs } from "../../modules/chat/model/use-messages";
import { chatServerModule } from "../../modules/chat/server";
import { chatSettings } from "../../modules/chat/server/settings";
import { withOwn } from "../../modules/chat/model/own";
import { chatClientModule } from "../../modules/chat/ui";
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
  await applyMigrations(services.usage.database, moduleMigrations([chatServerModule]));
  await services.settings.save("modules", { enabled: ["chat"] });
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: "setup-code-123456" }), [chatServerModule]);
  const post = (path: string, body: unknown, cookie = "") =>
    app.request(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, cookie }, body: JSON.stringify(body) });
  const admin = (await post("/api/auth/setup", { setupCode: "setup-code-123456", username: "owner", password: "a long enough password" })).headers.get("set-cookie")?.split(";")[0] ?? "";
  const send = (text: string, over: object = {}) => post("/api/modules/chat/send", { name: "Mina", text, browser: BROWSER, ...over });
  const read = async () => {
    const res = await app.request(`${ORIGIN}/api/modules/chat/messages`);
    const answer = answerFrom(await res.json());
    if (answer === null) throw new Error("no answer");
    return { ...answer, cache: res.headers.get("cache-control") };
  };
  return { services, app, post, send, read, admin, from: (next: string) => (address = next) };
}

describe("chat", () => {
  it("shows what listeners and DJs write, oldest first, in an answer that can be shared", async () => {
    const t = await station();
    expect((await t.send("hello")).status).toBe(200);
    expect((await t.post("/api/modules/chat/say", { name: "Sam", text: "welcome" }, t.admin)).status).toBe(200);
    const answer = await t.read();
    expect(answer.messages).toMatchObject([{ name: "Mina", text: "hello", staff: false }, { name: "owner", text: "welcome", staff: true }]);
    expect(answer).toMatchObject({ nameMaxLength: 30, messageMaxLength: 300, pollSeconds: 10, quietPollSeconds: 60, cache: "public, max-age=5" });
    expect((await t.post("/api/modules/chat/say", { name: "Sam", text: "x" })).status).toBe(401);
  });

  it("deletes a message, and muting removes what the person wrote and refuses more", async () => {
    const t = await station();
    await t.send("one");
    await t.send("two");
    const [first, second] = (await t.read()).messages;
    expect((await t.post("/api/modules/chat/delete", { id: first?.id }, t.admin)).status).toBe(200);
    expect((await t.post("/api/modules/chat/mute", { id: second?.id }, t.admin)).status).toBe(200);
    expect((await t.read()).messages).toEqual([]);
    t.from("198.51.100.4");
    expect((await t.send("three")).status).toBe(403);
    const list: unknown = await (await t.app.request(`${ORIGIN}/api/modules/chat/muted`, { headers: { cookie: t.admin } })).json();
    expect(list).toHaveProperty("muted");
    expect((list as { muted: unknown }).muted).toMatchObject([{ id: BROWSER, name: "Mina" }]);
    expect((await t.post("/api/modules/chat/unmute", { id: BROWSER }, t.admin)).status).toBe(200);
    expect((await t.send("four")).status).toBe(200);
  });

  it("keeps only the newest messages and refuses ones over the admin's lengths", async () => {
    const t = await station();
    await t.services.settings.write(chatSettings, { ...chatSettings.defaults, shownMessages: 10, messageMaxLength: 20, send: { maxRequests: 100, windowSeconds: 60 } });
    for (let i = 0; i < 13; i += 1) await t.send(`m${i}`);
    expect((await t.read()).messages.map((m) => m.text)).toEqual(Array.from({ length: 10 }, (_, i) => `m${i + 3}`));
    expect((await t.send("x".repeat(21))).status).toBe(400);
  });

  it("answers a change with what changed, and lays it over an older shared answer", async () => {
    const t = await station();
    const sent = await (await t.send("one")).json<{ message: { id: number; atUtcMs: number; name: string; text: string; staff: boolean } }>();
    expect(sent.message).toMatchObject({ name: "Mina", text: "one", staff: false });
    expect(withOwn([], { added: [{ message: sent.message, until: 100 }], removed: [] }, 50)).toEqual([sent.message]);
    expect(withOwn([], { added: [{ message: sent.message, until: 100 }], removed: [] }, 100)).toEqual([]);
    expect(withOwn([sent.message], { added: [], removed: [sent.message.id] }, 0)).toEqual([]);
    await t.send("two");
    const muted = await t.post("/api/modules/chat/mute", { id: sent.message.id }, t.admin);
    expect(await muted.json()).toMatchObject({ removed: [sent.message.id, sent.message.id + 1] });
  });

  it("writes a DJ's message under the account's name, whatever the browser sends and however long it is", async () => {
    const t = await station();
    await t.services.settings.write(chatSettings, { ...chatSettings.defaults, nameMaxLength: 3 });
    expect((await t.post("/api/modules/chat/say", { name: "Another DJ", text: "hi" }, t.admin)).status).toBe(200);
    expect((await t.read()).messages).toMatchObject([{ name: "owner", staff: true }]);
  });

  it("waits longer after each failed look, up to the admin's longest wait, with chance added", async () => {
    const t = await station();
    const pace = await t.read();
    expect([nextLookMs(pace, 0, 0, 0.5), nextLookMs(pace, 6, 0, 0.5)]).toEqual([10_000, 60_000]);
    expect([1, 2, 3].map((failures) => nextLookMs(pace, 0, failures, 0.5))).toEqual([20_000, 40_000, 80_000]);
    expect(nextLookMs(pace, 0, 30, 0.5)).toBe(240_000);
    expect([nextLookMs(pace, 0, 30, 0), nextLookMs(pace, 0, 30, 1)]).toEqual([180_000, 300_000]);
  });

  it("has a component for every slot", async () => {
    for (const slot of chatClientModule.manifest.uiSlots) expect(await chatClientModule.components[slot.componentId]?.()).toBeTypeOf("function");
  });
});
