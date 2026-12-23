import { afterEach, describe, expect, it, vi } from "vitest";
import { SqlAutoDjStore } from "../../platform/adapters/autoDj";
import { build, NOW } from "./support/autoDj";

/** What a refill reads from the library: a few rows at a random place, found by index. */
afterEach(() => vi.useRealTimers());

describe("Auto-DJ sampling", () => {
  it("samples from a random place in each playlist and in the library, wrapping round to the start", async () => {
    const t = build();
    const ids = [];
    for (let n = 1; n <= 6; n += 1) ids.push(await t.addTrack(n));
    const jingle = await t.addTrack(7, true);
    const playlistId = "00000000-0000-0000-0000-0000000000b1";
    await t.playlists.create(playlistId, { name: "P", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true }, NOW);
    await t.playlists.addTracks(playlistId, ids);
    const sorted = [...ids].sort();
    // The place is just at the last id, so the sample takes it and carries on from the first.
    const store = new SqlAutoDjStore(t.db, () => sorted[5]!);
    expect((await store.sample([playlistId], 3)).map((row) => row.id)).toEqual([sorted[5], sorted[0], sorted[1]]);
    expect((await store.sample([playlistId], 20)).map((row) => row.id).sort()).toEqual(sorted);
    const library = (await new SqlAutoDjStore(t.db).librarySample(40)).map((row) => row.id);
    expect(library.sort()).toEqual(sorted);
    expect(library).not.toContain(jingle);
    expect((await new SqlAutoDjStore(t.db).librarySample(2)).length).toBe(2);
  });

  it("finds a refill's songs by index, without reading a whole playlist or the whole library", async () => {
    const t = build();
    const id = await t.addTrack(1);
    const playlistId = "00000000-0000-0000-0000-0000000000b2";
    await t.playlists.create(playlistId, { name: "P", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true }, NOW);
    await t.playlists.addTracks(playlistId, [id]);
    const query = vi.spyOn(t.db, "query");
    const store = new SqlAutoDjStore(t.db);
    await store.sample([playlistId], 2);
    await store.inOrder([{ playlistId, after: { position: 0, trackId: id } }], 2);
    await store.librarySample(2);
    const asked = query.mock.calls.slice();
    query.mockRestore();
    for (const [sql, params] of asked) {
      const plan = await t.db.query<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, params);
      // "SCAN x" walks a whole table; the only ones allowed are over the rows already picked.
      const walked = plan.rows.map((row) => row.detail).filter((detail) => /^SCAN (tracks|playlist_tracks|t|pt)\b/.test(detail));
      expect(walked).toEqual([]);
    }
  });
});
