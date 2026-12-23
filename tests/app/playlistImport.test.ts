import { describe, expect, it } from "vitest";
import { decodePlaylist, importPlaylist, readPlaylistText, reportLines, type ImportSend } from "../../app/features/library-upload/model/playlistImport";

const LIMITS = { maxFileBytes: 100, maxEntries: 100, maxTracksPerChange: 2, maxNameLength: 100 };
const FILE = "#EXTM3U\na.mp3\nb.mp3\nmissing.mp3\nhttp://x/y.mp3\nA.mp3\nc.mp3\n";
const ADDED = ["a", "b", "c"].map((n) => ({ fileName: `${n}.mp3`, trackId: `t-${n}` }));

function fake(over: { save?: number; add?: (call: number) => number | null } = {}) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  let adds = 0;
  const send: ImportSend = async (path, body) => {
    calls.push({ path, body: body as Record<string, unknown> });
    if (path.endsWith("/save")) return over.save === undefined ? { status: 200, body: { ok: true, id: "pl1" } } : { status: over.save, body: null };
    adds += 1;
    const status = over.add?.(adds) ?? 200;
    return status === null ? null : { status, body: { ok: true, added: (body as { trackIds: string[] }).trackIds.length } };
  };
  return { calls, send };
}

describe("importPlaylist", () => {
  it("makes the playlist, adds the matched tracks in order a request at a time, and reports the rest", async () => {
    const { calls, send } = fake();
    const report = await importPlaylist({ fileName: "C:\\lists\\Morning mix.m3u", text: FILE, added: ADDED, limits: LIMITS, send });
    expect(calls[0]).toEqual({ path: "/api/admin/playlists/save", body: { name: "Morning mix", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true } });
    expect(calls.slice(1)).toEqual([
      { path: "/api/admin/playlists/tracks/add", body: { id: "pl1", trackIds: ["t-a", "t-b"] } },
      { path: "/api/admin/playlists/tracks/add", body: { id: "pl1", trackIds: ["t-c"] } },
    ]);
    expect(report).toEqual({ playlistName: "Morning mix", result: "done", added: 3, missing: ["missing.mp3"], unavailable: [], repeats: 1, skipped: 1, truncated: false, playlistId: "pl1" });
  });
  it("makes no playlist when nothing matches", async () => {
    const { calls, send } = fake();
    const report = await importPlaylist({ fileName: "x.pls", text: "[playlist]\nFile1=zzz.mp3", added: ADDED, limits: LIMITS, send });
    expect(calls).toEqual([]);
    expect(report.result).toBe("nothing");
    expect(reportLines(report)[0]).toContain("no playlist was made");
  });
  it("reports a refused save, an unreachable server and a stop half way", async () => {
    expect((await importPlaylist({ fileName: "x.m3u", text: FILE, added: ADDED, limits: LIMITS, send: fake({ save: 409 }).send })).result).toBe("failed");
    expect((await importPlaylist({ fileName: "x.m3u", text: FILE, added: ADDED, limits: LIMITS, send: async () => null })).result).toBe("failed");
    const half = await importPlaylist({ fileName: "x.m3u", text: FILE, added: ADDED, limits: LIMITS, send: fake({ add: (n) => (n === 2 ? 503 : 200) }).send });
    expect(half).toMatchObject({ result: "failed", added: 2 });
    expect(reportLines(half).join(" ")).toContain("2 tracks were added before it stopped");
  });
  it("cuts a long name to the limit and treats a request that throws as a failure", async () => {
    const { calls, send } = fake();
    await importPlaylist({ fileName: `${"n".repeat(300)}.m3u`, text: "a.mp3", added: ADDED, limits: { ...LIMITS, maxNameLength: 10 }, send });
    expect(calls[0]?.body.name).toBe("n".repeat(10));
    const report = await importPlaylist({ fileName: "x.m3u", text: FILE, added: ADDED, limits: LIMITS, send: async () => { throw new Error("down"); } });
    expect(report).toMatchObject({ result: "failed", added: 0 });
  });
  it("names the playlist when the file has no usable name, and carries the entry limit", async () => {
    const { calls, send } = fake();
    const report = await importPlaylist({ fileName: ".m3u", text: "a.mp3\nb.mp3", added: ADDED, limits: { ...LIMITS, maxEntries: 1 }, send });
    expect(calls[0]?.body.name).toBe("Imported playlist");
    expect(report).toMatchObject({ added: 1, truncated: true });
  });
});

describe("reportLines and readPlaylistText", () => {
  it("writes short plain sentences", () => {
    const lines = reportLines({ playlistName: "Mix", result: "done", added: 1, missing: ["a", "b", "c", "d", "e", "f"], repeats: 2, skipped: 1, truncated: true });
    expect(lines).toEqual([
      'Made the playlist "Mix" with 1 track.',
      "Skipped 6 entries with no matching file: a, b, c, d, e and more.",
      "Left out 2 repeated entries.",
      "Skipped 1 web address or empty line.",
      "The file had more entries than the limit; the rest were not read.",
    ]);
  });
  it("does not read a file over the limit, and survives one that cannot be read", async () => {
    let read = false;
    const holding = (text: string) => async () => new TextEncoder().encode(text).buffer;
    expect(await readPlaylistText({ size: 101, arrayBuffer: async () => ((read = true), new ArrayBuffer(0)) }, 100)).toBeNull();
    expect(read).toBe(false);
    expect(await readPlaylistText({ size: 3, arrayBuffer: holding("abc") }, 100)).toBe("abc");
    expect(await readPlaylistText({ size: 3, arrayBuffer: async () => Promise.reject(new Error("no")) }, 100)).toBeNull();
  });
  it("reads UTF-16 with a byte order mark and the older Windows encoding", () => {
    expect(decodePlaylist(Uint8Array.from([0xff, 0xfe, 0xe9, 0, 0x2e, 0]))).toBe("é.");
    expect(decodePlaylist(Uint8Array.from([0xfe, 0xff, 0, 0xe9]))).toBe("é");
    expect(decodePlaylist(Uint8Array.from([0xe9, 0x74, 0xe9]))).toBe("été");
    expect(decodePlaylist(new TextEncoder().encode("\ufeffété"))).toBe("été");
  });
  it("matches names written in another Unicode form, and locations in quotes", async () => {
    const report = await importPlaylist({ fileName: "x.m3u", text: '"C:\\music\\e\u0301.mp3"', added: [{ fileName: "\u00e9.mp3", trackId: "t" }], limits: LIMITS, send: fake().send });
    expect(report).toMatchObject({ added: 1, missing: [] });
  });
});

describe("entries whose file is not a new track", () => {
  it("lists them apart from entries with no matching file", async () => {
    const sent: unknown[] = [];
    const report = await importPlaylist({
      fileName: "mix.m3u",
      text: "a.mp3\nstored.mp3\nnowhere.mp3\n",
      added: [{ fileName: "a.mp3", trackId: "t1" }],
      unavailable: ["Stored.mp3"],
      limits: { maxFileBytes: 1000, maxEntries: 100, maxTracksPerChange: 50, maxNameLength: 100 },
      send: async (path, body) => (sent.push({ path, body }), path.endsWith("/save") ? { status: 200, body: { id: "p" } } : { status: 200, body: { added: 1 } }),
    });
    expect(report.unavailable).toEqual(["stored.mp3"]);
    expect(report.missing).toEqual(["nowhere.mp3"]);
    const lines = reportLines(report).join(" ");
    expect(lines).toContain("Skipped 1 entry whose file was already in the Library or could not be added: stored.mp3.");
    expect(lines).toContain("Skipped 1 entry with no matching file: nowhere.mp3.");
  });
});
