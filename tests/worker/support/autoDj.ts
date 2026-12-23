import { vi } from "vitest";
import { SqlLibraryStore } from "../../../platform/adapters/library";
import { SqlNowPlayingStore } from "../../../platform/adapters/nowPlaying";
import { SqlPlaylistStore } from "../../../platform/adapters/playlists";
import type { ObjectStorage } from "../../../platform/contracts";
import { createApp } from "../../../worker/app";
import { parseAppConfig } from "../../../worker/config";
import { makeServices } from "./services";

/** A station with an empty library, for the Auto-DJ tests. */
export const NOW = Date.parse("2026-03-02T10:00:00Z");
const storage = { getPublicUrl: (_target: string, key: string) => `https://cdn.test/${key}` } as unknown as ObjectStorage;
const NO_CUES = { startMs: null, introMs: null, outroMs: null, endMs: null };

export function build() {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const services = makeServices({ storage });
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: "euno-session-secret-0123456789abcdef", SETUP_CODE: "code" }));
  const db = services.usage.database;
  const library = new SqlLibraryStore(db);
  const addTrack = async (n: number, isJingle = false) => {
    const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
    await db.execute(
      "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)",
      [`obj-${n}`, `audio/${n}.mp3`, `hash-${n}`],
    );
    await library.add({
      id, storedObjectId: `obj-${n}`, title: `Song ${n}`, artist: `Artist ${n}`, album: `Album ${n}`, durationMs: 180_000,
      bpm: null, energy: null, camelotKey: null, beatOffsetMs: null, integratedLufs: null, cues: NO_CUES, isJingle, allowLoopMix: false, createdAtUtcMs: n,
    });
    return id;
  };
  const get = (path: string) => app.request(`https://euno.test${path}`);
  return { services, db, addTrack, get, playlists: new SqlPlaylistStore(db), nowPlaying: new SqlNowPlayingStore(db) };
}
