import type { AppServices } from "../../../worker/app";
import { LocalObjectStorage } from "../../../platform/adapters/local";
import { createApp } from "../../../worker/app";
import { parseAppConfig } from "../../../worker/config";
import { makeServices } from "./services";

export const SESSION = "euno-session-secret-0123456789abcdef";
export const SETUP = "my setup code";
export const PASSWORD = "a long enough password";
export const NO_CUES = { startMs: null, introMs: null, outroMs: null, endMs: null };
// An empty ID3 tag, then an MPEG layer III frame header.
export const MP3 = Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0, 1]);
// A `ftyp` box and an empty `moov` box.
export const M4A = Uint8Array.from([0, 0, 0, 12, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x76]);
export const NOT_AUDIO = Uint8Array.from([0x4d, 0x5a, 0x90, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
export const hashOf = (n: number) => n.toString(16).padStart(64, "0");

export function build(extra: Partial<AppServices> = {}) {
  const storage = new LocalObjectStorage({
    targets: [
      {
        targetId: "main",
        provider: "local",
        publicBaseUrl: "https://media.test",
        softCapBytes: 1_000_000,
        priority: 0,
        enabled: true,
      },
    ],
  });
  const services = makeServices({ storage, ...extra });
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
  return { services, storage, app, call, db: services.usage.database };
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
export const meta = (uploadId: string, extra: object = {}) => ({
  uploadId,
  title: "Song",
  artist: "Artist",
  album: "Album",
  durationMs: 180_000,
  bpm: 120,
  energy: 0.5,
  camelotKey: "8A",
  beatOffsetMs: 250,
  integratedLufs: -14,
  cues: NO_CUES,
  isJingle: false,
  allowLoopMix: false,
  ...extra,
});

export type Started = {
  hash: string;
  status: string;
  reason?: string;
  uploadId?: string;
  uploadUrl?: string;
  contentType?: string;
  trackId?: string;
}[];
export const start = async (t: Built, cookie: string, files: object[]): Promise<Started> =>
  (await (await t.call("POST", "/api/admin/library/upload/start", cookie, { files })).json<{ files: Started }>()).files;
export type Finished = {
  uploadId: string;
  status: string;
  reason?: string;
  trackId?: string;
}[];
export const finish = async (t: Built, cookie: string, items: object[]): Promise<Finished> =>
  (
    await (
      await t.call("POST", "/api/admin/library/upload/finish", cookie, {
        items,
      })
    ).json<{ items: Finished }>()
  ).items;
export async function send(t: Built, file: Started[number], bytes: Uint8Array): Promise<void> {
  await t.storage.putFromPresignedUrl(file.uploadUrl ?? "", bytes, file.contentType ?? "");
}
export const count = async (t: Built, table: string) => Number((await t.db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0]?.n);
