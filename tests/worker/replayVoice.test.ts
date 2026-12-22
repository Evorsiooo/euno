import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MultiBucketObjectStorage } from "../../platform/adapters/cloudflare/MultiBucketObjectStorage";
import { LocalObjectStorage } from "../../platform/adapters/local/LocalObjectStorage";
import { makePrincipal, type SessionPrincipal } from "../../platform/contracts";
import { createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createReplays } from "../../worker/replays";
import { createReplayVoice } from "../../worker/replayVoice";
import { createApiRoutes } from "../../worker/routes";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { makeServices } from "./support/services";

const T0 = 1_700_000_000_000;
const WEBM = [0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4];

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => vi.useRealTimers());

const who = (userId: string, role: SessionPrincipal["role"]): SessionPrincipal =>
  makePrincipal({ userId, role, channels: { kind: "all" }, issuedAtUtcMs: T0, expiresAtUtcMs: T0 + 3_600_000 });
const dj = who("dj-a", "dj");
const otherDj = who("dj-b", "dj");

function build() {
  const storage = new LocalObjectStorage({ targets: [{ targetId: "primary", provider: "local", publicBaseUrl: "https://files.example", softCapBytes: 1_000_000_000, priority: 1, enabled: true }] });
  const services = { ...makeServices(), storage };
  const replays = createReplays(services, async (id) => id);
  const voice = createReplayVoice(services, () => undefined);
  const request = async (principal: SessionPrincipal, path: string, body?: Record<string, unknown>) => {
    const app = new Hono<{ Bindings: Record<string, never> }>();
    registerRoutes(app, createApiRoutes<Record<string, never>>({ resolveReplays: () => replays, resolveReplayVoice: () => voice }), {
      ...createRuntimeDeps(services, parseAppConfig({})),
      authenticate: () => Promise.resolve({ authenticated: true, principal }),
      recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
      checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: T0 }),
      deriveActorKey: () => Promise.resolve("actor"),
    });
    const response = await app.request(`/api/studio/replays${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channelId: "main", ...body }) });
    return { status: response.status, body: await response.json<Record<string, unknown>>() };
  };
  const count = async (table: string) => Number((await services.usage.database.query<{ n: number } & Record<string, unknown>>(`SELECT COUNT(*) AS n FROM ${table}`, [])).rows[0]!.n);
  /** Sends one file the way the Studio does: a link, the bytes, then the note on the show. */
  const sendFile = async (principal: SessionPrincipal, replayId: string, bytes = WEBM) => {
    const link = await request(principal, "/voice/upload", { replayId, bytes: bytes.length, contentType: "audio/webm" });
    if (link.status !== 200) return link.status;
    await storage.putFromPresignedUrl(link.body.uploadUrl as string, new Uint8Array(bytes), "audio/webm");
    return (await request(principal, "/voice/finish", { replayId, uploadId: link.body.uploadId, agoMs: 10_000, durationMs: 10_000 })).status;
  };
  const start = async () => {
    await replays.started({ channelId: "main", userId: "dj-a", title: "Night" });
    return (await request(dj, "/voice?channelId=main")).body.replayId as string;
  };
  return { services, storage, replays, request, sendFile, start, count };
}

describe("the DJ's voice in a replay", () => {
  it("tells only the host which show to record", async () => {
    const t = build();
    expect(await t.start()).toEqual(expect.any(String));
    expect((await t.request(dj, "/voice?channelId=main")).body).toMatchObject({ segmentSeconds: 60, bitsPerSecond: 64_000 });
    expect((await t.request(otherDj, "/voice?channelId=main")).body.replayId).toBeNull();
  });

  it("notes a sent file on the show's clock", async () => {
    const t = build();
    const replayId = await t.start();
    vi.setSystemTime(T0 + 70_000);
    expect(await t.sendFile(dj, replayId)).toBe(200);
    const rows = await t.services.usage.database.query<{ at_ms: number; duration_ms: number } & Record<string, unknown>>("SELECT at_ms, duration_ms FROM replay_voice", []);
    expect(rows.rows).toEqual([{ at_ms: 60_000, duration_ms: 10_000 }]);
    expect(await t.count("pending_uploads")).toBe(0);
  });

  it("refuses another DJ, a file that is not audio, and a show long over", async () => {
    const t = build();
    const replayId = await t.start();
    expect(await t.sendFile(otherDj, replayId)).toBe(409);
    expect(await t.sendFile(dj, replayId, [9, 9, 9, 9, 9, 9, 9, 9])).toBe(409);
    await t.replays.ended("main");
    expect(await t.sendFile(dj, replayId)).toBe(200);
    vi.setSystemTime(T0 + 3_600_000 - 1);
    expect(await t.sendFile(dj, replayId)).toBe(409);
    expect(await t.count("replay_voice")).toBe(1);
  });

  it("removes a page of files with few database queries, whatever the page holds", async () => {
    const t = build();
    const added = vi.fn(() => Promise.resolve([]));
    const real = new MultiBucketObjectStorage({ targets: [], addedTargets: added, getTargetUsedBytes: () => Promise.resolve(0) });
    const deleted: string[] = [];
    Object.assign(real, { erase: (_target: string, key: string) => Promise.resolve(void deleted.push(key)) });
    const replayId = await t.start();
    for (let index = 0; index < 25; index += 1) expect(await t.sendFile(dj, replayId)).toBe(200);
    const database = t.services.usage.database;
    let statements = 0;
    const counted = {
      query: (...args: Parameters<typeof database.query>) => ((statements += 1), database.query(...args)),
      execute: (...args: Parameters<typeof database.execute>) => ((statements += 1), database.execute(...args)),
      batch: (list: Parameters<typeof database.batch>[0]) => ((statements += list.length), database.batch(list)),
    } as typeof database;
    const voice = createReplayVoice({ ...t.services, storage: real, usage: { ...t.services.usage, database: counted } })!;
    expect(await voice.discard(replayId)).toBe(true);
    expect(deleted).toHaveLength(25);
    expect(added).toHaveBeenCalledTimes(1);
    expect(statements).toBeLessThanOrEqual(6);
  });

  it("removes the voice files with the replay, a few per request", async () => {
    const t = build();
    const replayId = await t.start();
    for (let index = 0; index < 3; index += 1) expect(await t.sendFile(dj, replayId)).toBe(200);
    await t.replays.ended("main");
    await t.services.settings.save("replays", { ...SETTINGS_GROUPS.replays.defaults, voiceDeletesPerRequest: 2 });
    let asked = 0;
    let more = true;
    while (more && asked < 5) {
      more = (await t.request(dj, "/delete", { id: replayId })).body.more === true;
      asked += 1;
    }
    expect(await t.count("replay_voice")).toBe(0);
    expect(await t.count("stored_objects")).toBe(0);
    expect(await t.count("replays")).toBe(0);
  });
});
