import { describe, expect, it } from "vitest";
import type { Database } from "../../platform/contracts";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { MP3, adminCookie, build, count, finish, hashOf, meta, send, start, type Built, type Started } from "./support/uploadRig";

const TRACKS = 1_000;
const BATCH = SETTINGS_GROUPS.library.defaults.maxFilesPerRequest;

/** Counts every statement sent to the database, reads and writes. */
function counting(t: Built) {
  const seen = { statements: 0 };
  const db = t.db as unknown as Record<keyof Database, (...args: unknown[]) => unknown>;
  for (const name of ["query", "execute", "batch"] as const) {
    const real = db[name]?.bind(t.db);
    if (real === undefined) continue;
    db[name] = (...args: unknown[]) => {
      seen.statements += name === "batch" && Array.isArray(args[0]) ? args[0].length : 1;
      return real(...args);
    };
  }
  return seen;
}

const files = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ hash: hashOf(from + i + 1), bytes: MP3.length, kind: "mp3" }));

async function importRange(t: Built, cookie: string, from: number, to: number): Promise<Started> {
  const all: Started = [];
  for (let at = from; at < to; at += BATCH) {
    const answers = await start(t, cookie, files(at, Math.min(to, at + BATCH)));
    all.push(...answers);
    const wanted = answers.filter((file) => file.status === "upload");
    for (const file of wanted) await send(t, file, MP3);
    if (wanted.length > 0) await finish(t, cookie, wanted.map((file) => meta(file.uploadId ?? "")));
  }
  return all;
}

describe("a 1,000-track import", () => {
  it("resumes after a stop without a second copy, and costs the same per track however large it is", async () => {
    const t = build();
    const cookie = await adminCookie(t);
    const seen = counting(t);

    // Stopped half way.
    await importRange(t, cookie, 0, TRACKS / 2);
    const firstHalf = seen.statements;
    expect(await count(t, "tracks")).toBe(TRACKS / 2);

    // Choosing the same 1,000 files again only reads for the ones already there.
    seen.statements = 0;
    const resumed = await start(t, cookie, files(0, BATCH));
    expect(resumed.every((file) => file.status === "exists")).toBe(true);
    const skippedBatch = seen.statements;

    seen.statements = 0;
    const answers = await importRange(t, cookie, 0, TRACKS);
    expect(answers.filter((file) => file.status === "exists")).toHaveLength(TRACKS / 2);
    expect(answers.filter((file) => file.status === "upload")).toHaveLength(TRACKS / 2);
    expect(await count(t, "tracks")).toBe(TRACKS);
    expect(await count(t, "stored_objects")).toBe(TRACKS);
    expect(await count(t, "pending_uploads")).toBe(0);

    // A constant few statements for each new track, and one read or so for a whole round of known ones.
    expect(skippedBatch).toBeLessThanOrEqual(3);
    expect(firstHalf / (TRACKS / 2)).toBeLessThanOrEqual(7);
    expect(seen.statements).toBeLessThanOrEqual(firstHalf + (TRACKS / 2 / BATCH) * 3);
  }, 120_000);
});
