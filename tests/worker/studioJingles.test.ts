import { describe, expect, it } from "vitest";
import { SqlLibraryStore } from "../../platform/adapters/library";
import { makeServices } from "./support/services";

describe("jingle addresses", () => {
  it("are looked up for a whole page in few queries", async () => {
    const db = makeServices().usage.database;
    const ids = Array.from({ length: 120 }, (_, n) => `track-${n}`);
    for (const [n, id] of ids.entries()) {
      await db.execute(
        "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)",
        [`obj-${n}`, `audio/${n}.mp3`, `hash-${n}`],
      );
      await new SqlLibraryStore(db).add({
        id, storedObjectId: `obj-${n}`, title: id, artist: "A", album: "", durationMs: 1_000, bpm: null, energy: null, camelotKey: null, beatOffsetMs: null,
        integratedLufs: null, cues: { startMs: null, introMs: null, outroMs: null, endMs: null }, isJingle: true, allowLoopMix: false, createdAtUtcMs: n,
      });
    }
    let queries = 0;
    const counted = new SqlLibraryStore({ ...db, query: (sql, params) => ((queries += 1), db.query(sql, params)) });
    const found = await counted.audioOfMany(ids);
    expect(found.size).toBe(120);
    expect(found.get("track-7")).toEqual({ targetId: "main", objectKey: "audio/7.mp3" });
    expect(queries).toBe(2);
  });
});
