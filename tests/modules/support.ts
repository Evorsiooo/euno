import { vi } from "vitest";
import { SERVER_MODULES } from "../../modules/server";
import { WebCryptoAuthProvider } from "../../platform/adapters/auth";
import { SqlLibraryStore } from "../../platform/adapters/library";
import type { ObjectStorage } from "../../platform/contracts";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { moduleMigrations } from "../../worker/modules";
import { createStudioSessionService } from "../../worker/services";
import { makeServices, seedUser } from "../worker/support/services";

/** The whole app with the shipped modules switched on, for their tests. */
export const NOW = Date.parse("2026-03-02T10:00:00Z");
const ORIGIN = "https://euno.test";
const SECRET = "euno-session-secret-0123456789abcdef";
const storage = { getPublicUrl: (_target: string, key: string) => `https://cdn.test/${key}` } as unknown as ObjectStorage;
const NO_CUES = { startMs: null, introMs: null, outroMs: null, endMs: null };

export type Call = { readonly method?: string; readonly body?: unknown; readonly as?: string; readonly ip?: string; readonly headers?: Readonly<Record<string, string>> };

export async function station() {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const base = makeServices({ storage, clientAddress: (request) => request.headers.get("x-test-ip") });
  const studioSessions = createStudioSessionService(base.coordinator, base.usage, () => {});
  const services = { ...base, studioSessions };
  const db = services.usage.database;
  await applyMigrations(db, moduleMigrations(SERVER_MODULES));
  await services.settings.save("modules", { enabled: SERVER_MODULES.map((module) => module.manifest.id) });
  const config = parseAppConfig({ SESSION_SECRET: SECRET });
  const app = createApp(services, config);
  const auth = new WebCryptoAuthProvider({
    session: { cookieName: config.session.cookieName, sessionSecret: SECRET, ttlSeconds: 86_400, secure: true, sameSite: "Lax", path: "/" },
  });
  const cookies = new Map<string, string>();
  const account = async (id: string, role: "admin" | "dj" | "listener") => {
    await seedUser(services, id, role);
    cookies.set(id, (await auth.issueSessionCookie({ userId: id, role, channels: { kind: "all" } })).split(";")[0] ?? "");
  };
  await account("admin", "admin");
  await account("dj", "dj");
  await account("other", "dj");
  await account("listener", "listener");

  const call = (path: string, { method = "GET", body, as, ip = "1.1.1.1", headers = {} }: Call = {}) =>
    app.request(`${ORIGIN}${path}`, {
      method,
      headers: { origin: ORIGIN, "x-test-ip": ip, ...(as === undefined ? {} : { cookie: cookies.get(as) ?? "" }), ...(body === undefined || body instanceof URLSearchParams ? {} : { "content-type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body: body instanceof URLSearchParams ? body : JSON.stringify(body) }),
    });

  const library = new SqlLibraryStore(db);
  const addTrack = async (n: number, options: { readonly artist?: string; readonly jingle?: boolean } = {}) => {
    const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
    await db.execute(
      "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)",
      [`obj-${n}`, `audio/${n}.mp3`, `hash-${n}`],
    );
    await library.add({
      id, storedObjectId: `obj-${n}`, title: `Song ${n}`, artist: options.artist ?? `Artist ${n}`, album: `Album ${n}`, durationMs: 180_000,
      bpm: null, energy: null, camelotKey: null, beatOffsetMs: null, integratedLufs: null, cues: NO_CUES, isJingle: options.jingle === true, allowLoopMix: false, createdAtUtcMs: n,
    });
    return id;
  };
  return { services, db, call, addTrack };
}
