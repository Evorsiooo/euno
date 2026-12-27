import { afterEach, describe, expect, it, vi } from "vitest";
import { callInsServerModule } from "../../modules/call-ins/server";
import { callInsSettings } from "../../modules/call-ins/server/settings";
import { callInsClientModule } from "../../modules/call-ins/ui";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { moduleMigrations } from "../../worker/modules";
import { makeServices } from "../worker/support/services";
import { NOW, rig } from "../worker/support/voiceRig";

const ORIGIN = "https://euno.test";
const SESSION = "euno-session-secret-0123456789abcdef";

type Ticket = { id: string; key: string };
type Desk = { live: boolean; open: boolean; callers: { id: string; name: string; status: string; muted: boolean }[] };

async function station() {
  const { service } = rig();
  const removed = vi.spyOn(service, "removeFrom");
  const services = makeServices({ voiceShows: service, clientAddress: () => "203.0.113.7" });
  await applyMigrations(services.usage.database, moduleMigrations([callInsServerModule]));
  await services.settings.save("modules", { enabled: ["call-ins"] });
  await services.settings.write(callInsSettings, { ...callInsSettings.defaults, maxWaiting: 2, maxOnAir: 1, ask: { maxRequests: 100, windowSeconds: 60 } });
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: "setup-code-123456" }), [callInsServerModule]);
  const post = (path: string, body: unknown, cookie = "") =>
    app.request(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, cookie }, body: JSON.stringify(body) });
  const admin = (await post("/api/auth/setup", { setupCode: "setup-code-123456", username: "owner", password: "a long enough password" })).headers.get("set-cookie")?.split(";")[0] ?? "";
  const call = (path: string, body: unknown) => post(`/api/modules/call-ins/${path}`, body);
  const dj = (path: string, body: unknown) => post(`/api/modules/call-ins/${path}`, body, admin);
  const open = async () => (await (await app.request(`${ORIGIN}/api/modules/call-ins/open`)).json<{ open: boolean }>()).open;
  const ask = async (name: string) => (await call("ask", { name })).json<Ticket>();
  const mine = async ({ id, key }: Ticket) => (await call("mine", { id, key })).json<{ status: string; muted: boolean; providerId: string | null }>();
  const desk = async () => (await app.request(`${ORIGIN}/api/modules/call-ins/desk`, { headers: { cookie: admin } })).json<Desk>();
  const goLive = async () => {
    await service.joinAsDj("default", "dj-1", "host");
    expect((await dj("take", { open: true })).status).toBe(200);
  };
  const make = async (username: string, role: string) => post("/api/admin/users", { username, password: "a long enough password", role }, admin);
  const signIn = async (username: string) => (await post("/api/auth/sign-in", { username, password: "a long enough password" })).headers.get("set-cookie")?.split(";")[0] ?? "";
  return { post, make, signIn, service, app, call, dj, open, ask, mine, desk, goLive, removed };
}

afterEach(() => vi.useRealTimers());

describe("call-ins", () => {
  it("takes calls only while a show is live and the DJ switched them on", async () => {
    const t = await station();
    expect(await t.open()).toBe(false);
    expect((await t.dj("take", { open: true })).status).toBe(409);
    expect((await t.call("ask", { name: "Mina" })).status).toBe(409);
    await t.goLive();
    expect(await t.open()).toBe(true);
    await t.service.end("default");
    expect(await t.open()).toBe(false);
    expect(await t.desk()).toMatchObject({ live: false, open: false });
    expect((await t.call("take", { open: true })).status).toBe(401);
  });

  it("lets no other DJ handle the calls of a show", async () => {
    const t = await station();
    await t.goLive();
    const mina = await t.ask("Mina");
    await t.make("other", "dj");
    const other = await t.signIn("other");
    for (const [path, body] of [["take", { open: false }], ["air", { id: mina.id }], ["mute", { id: mina.id, muted: false }], ["end", { id: mina.id }]] as const) {
      expect((await t.post(`/api/modules/call-ins/${path}`, body, other)).status, path).toBe(409);
    }
    const seen = await (await t.app.request(`${ORIGIN}/api/modules/call-ins/desk`, { headers: { cookie: other } })).json<Desk>();
    expect(seen.callers).toEqual([]);
  });

  it("puts a caller on air, gives only them a way into the room, mutes them and ends the call", async () => {
    const t = await station();
    await t.goLive();
    const mina = await t.ask("Mina");
    const lee = await t.ask("Lee");
    expect((await t.call("ask", { name: "Third" })).status).toBe(409);
    expect((await t.call("join", { id: mina.id, key: mina.key })).status).toBe(409);
    expect((await t.dj("air", { id: mina.id })).status).toBe(200);
    expect((await t.dj("air", { id: lee.id })).status).toBe(409);
    expect((await t.call("join", { id: mina.id, key: lee.key })).status).toBe(409);
    const join = await (await t.call("join", { id: mina.id, key: mina.key })).json<{ join: { providerId: string; token: string } }>();
    expect(join.join).toMatchObject({ providerId: "a" });
    expect((await t.dj("mute", { id: mina.id, muted: true })).status).toBe(200);
    expect(await t.mine(mina)).toMatchObject({ status: "air", muted: true, providerId: "a" });
    expect((await t.desk()).callers).toMatchObject([{ name: "Mina", status: "air", muted: true }, { name: "Lee", status: "waiting" }]);
    expect((await t.dj("end", { id: mina.id })).status).toBe(200);
    expect(t.removed).toHaveBeenCalledWith("a", expect.any(String), { participantId: mina.id, memberId: null });
    expect(await t.mine(mina)).toMatchObject({ status: "ended" });
    expect((await t.call("join", { id: mina.id, key: mina.key })).status).toBe(409);
  });

  it("holds a mute at the voice service, and gives a new join after it", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const t = await station();
    const muted = vi.spyOn(t.service, "setMuted");
    await t.goLive();
    const mina = await t.ask("Mina");
    await t.dj("air", { id: mina.id });
    const joins = vi.spyOn(t.service, "joinAsCaller");
    const join = () => t.call("join", { id: mina.id, key: mina.key });
    await t.dj("mute", { id: mina.id, muted: true });
    expect(muted).not.toHaveBeenCalled();
    await join();
    await t.desk();
    await t.desk();
    const who = ["a", expect.any(String), { participantId: mina.id, memberId: null }] as const;
    expect(muted.mock.calls).toEqual([[...who, true], [...who, true]]);
    expect(await t.mine(mina)).toMatchObject({ rejoin: false });
    await t.dj("mute", { id: mina.id, muted: false });
    expect(muted).toHaveBeenLastCalledWith(...who, false);
    expect(await t.mine(mina)).toMatchObject({ rejoin: true });
    await t.desk();
    expect(muted).toHaveBeenCalledTimes(3);
    expect((await join()).status).toBe(200);
    expect(joins).toHaveBeenCalledTimes(2);
    expect(await t.mine(mina)).toMatchObject({ rejoin: false });
  });

  it("sends the waiting away when calls are switched off, and lets a caller leave", async () => {
    const t = await station();
    await t.goLive();
    const mina = await t.ask("Mina");
    const lee = await t.ask("Lee");
    await t.call("leave", { id: lee.id, key: lee.key });
    expect((await t.desk()).callers.map((c) => c.name)).toEqual(["Mina"]);
    await t.dj("take", { open: false });
    expect(await t.mine(mina)).toMatchObject({ status: "ended" });
  });

  it("forgets a caller whose browser stopped asking, and ends a call that is too long", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = await station();
    await t.goLive();
    const gone = await t.ask("Gone");
    const stays = await t.ask("Stays");
    await t.dj("air", { id: stays.id });
    await t.call("join", { id: stays.id, key: stays.key });
    const { goneSeconds, callMaxMinutes } = callInsSettings.defaults;
    for (let passed = 0; passed <= callMaxMinutes * 60; passed += goneSeconds - 1) {
      vi.advanceTimersByTime((goneSeconds - 1) * 1_000);
      await t.mine(stays);
    }
    expect(await t.mine(gone)).toMatchObject({ status: "ended" });
    expect(await t.mine(stays)).toMatchObject({ status: "ended" });
    expect(t.removed).toHaveBeenCalledTimes(1);
    expect((await t.desk()).callers).toEqual([]);
  });

  it("removes a caller who stopped asking, even once their place is taken", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = await station();
    await t.goLive();
    const mina = await t.ask("Mina");
    await t.dj("air", { id: mina.id });
    await t.call("join", { id: mina.id, key: mina.key });
    vi.advanceTimersByTime((callInsSettings.defaults.goneSeconds + 1) * 1_000);
    await t.ask("Lee");
    expect(t.removed).toHaveBeenCalledWith("a", expect.any(String), { participantId: mina.id, memberId: null });
    expect((await t.desk()).callers.map((c) => c.name)).toEqual(["Lee"]);
  });

  it("gives one join however often it is asked, and takes out a caller ended while joining", async () => {
    // The test voice service counts time from its own clock.
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const t = await station();
    await t.goLive();
    const mina = await t.ask("Mina");
    await t.dj("air", { id: mina.id });
    const real = t.service.joinAsCaller.bind(t.service);
    const joins = vi.spyOn(t.service, "joinAsCaller");
    const token = async () => (await (await t.call("join", { id: mina.id, key: mina.key })).json<{ join: { token: string } }>()).join.token;
    expect(await token()).toBe(await token());
    expect(joins).toHaveBeenCalledTimes(1);
    const lee = await t.ask("Lee");
    await t.dj("end", { id: mina.id });
    await t.dj("air", { id: lee.id });
    t.removed.mockClear();
    joins.mockImplementation(async (channel, participant) => {
      await t.dj("end", { id: participant });
      return real(channel, participant);
    });
    expect((await t.call("join", { id: lee.id, key: lee.key })).status).toBe(409);
    expect(t.removed).toHaveBeenCalledWith("a", expect.any(String), { participantId: lee.id, memberId: null });
  });

  it("gives one join to requests sent together", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const t = await station();
    await t.goLive();
    const mina = await t.ask("Mina");
    await t.dj("air", { id: mina.id });
    const joins = vi.spyOn(t.service, "joinAsCaller");
    const answers = await Promise.all(Array.from({ length: 10 }, async () => t.call("join", { id: mina.id, key: mina.key })));
    expect(joins).toHaveBeenCalledTimes(1);
    expect(answers.map((res) => res.status).filter((status) => status === 200).length).toBeGreaterThanOrEqual(1);
  });

  it("ends every call with the show, and the next show starts with calls off", async () => {
    const t = await station();
    await t.goLive();
    const mina = await t.ask("Mina");
    await t.service.end("default");
    await t.service.joinAsDj("default", "dj-1", "host");
    expect(await t.open()).toBe(false);
    expect(await t.mine(mina)).toMatchObject({ status: "ended" });
    expect((await t.desk()).callers).toEqual([]);
  });

  it("has a component for every slot", async () => {
    for (const slot of callInsClientModule.manifest.uiSlots) expect(await callInsClientModule.components[slot.componentId]?.()).toBeTypeOf("function");
  });
});
