import { expect } from "vitest";
import { createApp } from "../../../worker/app";
import { parseAppConfig } from "../../../worker/config";
import { adminCookie, build, finish, hashOf, meta, MP3, send, SESSION, SETUP, start, type Built } from "./uploadRig";

/** A backup storage kept in memory, answering the signed requests the app makes. */
export function fakeS3() {
  const objects = new Map<string, Uint8Array>();
  let down = false;
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    if (down) return new Response(null, { status: 500 });
    const key = decodeURIComponent(new URL(url).pathname.slice("/backups/".length));
    if (init.method === "PUT") {
      objects.set(key, new Uint8Array(init.body as Uint8Array));
      return new Response(null);
    }
    if (init.method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const found = objects.get(key);
    if (found === undefined) return new Response(null, { status: 404 });
    return new Response(init.method === "HEAD" ? null : (found as Uint8Array<ArrayBuffer>), { headers: { "content-length": String(found.length) } });
  };
  return { objects, fetch, break: (value: boolean) => void (down = value) };
}

export const TARGET = { endpointUrl: "https://s3.example.com", region: "auto", bucket: "backups", accessKeyId: "key", secretAccessKey: "very-secret" };

export function rig() {
  const t = build();
  const s3 = fakeS3();
  Object.assign(t.services, {
    publicFetch: s3.fetch,
    storageFetch: async (url: string, init: RequestInit) => {
      await t.storage.putFromPresignedUrl(url, init.body as Uint8Array, new Headers(init.headers).get("content-type") ?? "");
      return new Response(null);
    },
  });
  const app = createApp(t.services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call: Built["call"] = (method, path, cookie, body) =>
    app.request(`https://euno.test${path}`, { method, headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { ...t, call, s3 };
}
export type Rig = ReturnType<typeof rig>;

export async function upload(t: Rig, admin: string, n: number, title: string) {
  const [file] = await start(t, admin, [{ hash: hashOf(n), bytes: MP3.length, kind: "mp3" }]);
  await send(t, file!, MP3);
  const [done] = await finish(t, admin, [meta(file!.uploadId!, { title })]);
  return done!.trackId!;
}

export interface View {
  storage: { bucket: string; usable: boolean } | null;
  progress: { kind: string; phase: string; missing?: number; names?: string[] } | null;
  error: string | null;
  backups: { id: string; preset: string; files: number; beforeRestore: boolean }[] | null;
}
export const view = async (t: Rig, admin: string) => (await t.call("GET", "/api/admin/backups", admin)).json<View>();

/** Steps until nothing is under way, as the Backups page does. */
export async function run(t: Rig, admin: string): Promise<View> {
  for (let i = 0; i < 200; i += 1) {
    await t.call("POST", "/api/admin/backups/step", admin, {});
    const now = await view(t, admin);
    if (now.progress === null || now.progress.phase === "done") return now;
  }
  throw new Error("never finished");
}

export async function connected() {
  const t = rig();
  const admin = await adminCookie(t);
  // No backups of their own: each test asks for the ones it needs.
  await t.services.settings.save("backups", { ...(await t.services.settings.get("backups")), everyHours: 0 });
  expect((await t.call("POST", "/api/admin/backups/storage", admin, TARGET)).status).toBe(200);
  const id = await upload(t, admin, 1, "Kept song");
  return { t, admin, id };
}

export async function backUp(t: Rig, admin: string, preset: "full" | "light") {
  expect((await t.call("POST", "/api/admin/backups/start", admin, { preset })).status).toBe(200);
  return run(t, admin);
}

export const songKey = async (t: Rig) => String((await t.db.query<{ object_key: string }>("SELECT object_key FROM stored_objects")).rows[0]?.object_key);
export const titles = async (t: Rig) => (await t.db.query<{ title: string }>("SELECT title FROM tracks ORDER BY title")).rows.map((row) => row.title);
export const pooled = (t: Rig) => [...t.s3.objects.keys()].filter((key) => key.startsWith("files/"));
