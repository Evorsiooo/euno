import { SqlLibraryStore } from "../../../platform/adapters/library";
import type { NewTrack, ObjectStorage } from "../../../platform/contracts";
import { createApp } from "../../../worker/app";
import { parseAppConfig } from "../../../worker/config";
import { makeServices } from "./services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
export const PASSWORD = "a long enough password";
export const NO_CUES = { startMs: null, introMs: null, outroMs: null, endMs: null };

export function build(withStorage = true) {
  const deleted: string[] = [];
  let failDelete = false;
  let failPublic = false;
  const storage = {
    getPublicUrl: (target: string, key: string) => {
      if (failPublic) throw new Error("no public address");
      return `https://files.test/${target}/${key}`;
    },
    delete: async (target: string, key: string) => {
      if (failDelete) throw new Error("bucket down");
      deleted.push(`${target}/${key}`);
    },
  } as unknown as ObjectStorage;
  const services = makeServices({ storage: withStorage ? storage : null });
  const db = services.usage.database;
  const store = new SqlLibraryStore(db);
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(cookie === undefined ? {} : { cookie }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const object = async (id: string) =>
    db.execute(
      "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)",
      [id, `audio/${id}`, `hash-${id}`],
    );
  const track = async (n: number, extra: Partial<NewTrack> = {}) => {
    const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
    const objectId = extra.storedObjectId ?? `obj-${n}`;
    if (extra.storedObjectId === undefined) await object(objectId);
    await store.add({
      id,
      storedObjectId: objectId,
      title: `Song ${n}`,
      artist: "Artist A",
      album: "Album A",
      durationMs: 200_000,
      bpm: null,
      energy: null,
      camelotKey: null, beatOffsetMs: null,
      integratedLufs: null,
      cues: NO_CUES,
      isJingle: false,
      allowLoopMix: false,
      createdAtUtcMs: 1_000 + n,
      ...extra,
    });
    return id;
  };
  return {
    services,
    call,
    store,
    track,
    deleted,
    db,
    failDeletes: () => (failDelete = true),
    failPublicUrls: () => (failPublic = true),
  };
}
export type Built = ReturnType<typeof build>;
export const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
export const adminCookie = async (t: Built) =>
  cookieOf(
    await t.call("POST", "/api/auth/setup", undefined, {
      setupCode: SETUP,
      username: "admin",
      password: PASSWORD,
    }),
  );
