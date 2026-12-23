import { afterEach, describe, expect, it, vi } from "vitest";
import { lineAt, parseLrc, parseTtml, readLyrics } from "../../modules/lyrics/parse";
import { lrclibProvider } from "../../modules/lyrics/server/lrclib";
import { lyricsSettings } from "../../modules/lyrics/server/settings";
import { station } from "./support";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("reading lyrics files", () => {
  it("reads LRC with repeated stamps, an offset and word stamps", () => {
    const lines = parseLrc("[ar:Someone]\n[offset:+500]\n[00:10.00][00:30.5] Chorus\n[00:20.123]<00:20.20>Two <00:21.00>words\n[00:40.00]\n");
    expect(lines).toEqual([
      { atMs: 9_500, text: "Chorus" },
      { atMs: 19_623, text: "Two words" },
      { atMs: 30_000, text: "Chorus" },
      { atMs: 39_500, text: "" },
    ]);
  });

  it("reads TTML paragraphs, spans, entities and both kinds of time", () => {
    const file = `<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml"><body><div>
      <p begin="00:00:12.500" end="00:00:15.000">Rock &amp; roll<br/>tonight</p>
      <p begin="1:02.5"><span begin="1:02.5">Word</span> <span begin="1:03">by word</span></p>
      <tt:p begin="5s">First</tt:p>
      <p><span begin="90000ms">From a span</span></p>
      <p begin="12f">frames are not read</p>
    </div></body></tt>`;
    expect(parseTtml(file)).toEqual([
      { atMs: 5_000, text: "First" },
      { atMs: 12_500, text: "Rock & roll tonight" },
      { atMs: 62_500, text: "Word by word" },
      { atMs: 90_000, text: "From a span" },
    ]);
  });

  it("takes plain text as words with no timing, and nothing from an empty file", () => {
    expect(readLyrics("\uFEFF[ti:Song]\nOne\n\nTwo\n")).toEqual([{ atMs: null, text: "One" }, { atMs: null, text: "" }, { atMs: null, text: "Two" }]);
    expect(readLyrics("  \n")).toEqual([]);
  });

  it("stays quick on a file of unclosed tags", () => {
    const started = performance.now();
    expect(readLyrics(`<tt>${"<p begin='1s'>".repeat(20_000)}`)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("finds the line being sung", () => {
    const lines = [{ atMs: 1_000, text: "a" }, { atMs: 2_000, text: "b" }];
    expect([0, 1_000, 1_999, 5_000].map((at) => lineAt(lines, at))).toEqual([-1, 0, 0, 1]);
  });
});

describe("asking lrclib.net", () => {
  const song = { title: "T", artist: "A", album: "B", durationSeconds: 180 };

  it("names itself, sends the track, and prefers timed words", async () => {
    const fetcher = vi.fn(async () => Response.json({ syncedLyrics: "[00:01.00] hi", plainLyrics: "hi" }));
    expect(await lrclibProvider(fetcher).find(song, 1_000)).toEqual([{ atMs: 1_000, text: "hi" }]);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://lrclib.net/api/get?track_name=T&artist_name=A&duration=180&album_name=B");
    expect((init.headers as Record<string, string>)["user-agent"]).toMatch(/^Euno\/.+\(https:/);
  });

  it("takes 404 as no words, fails on other errors, and asks nothing without an artist", async () => {
    expect(await lrclibProvider(async () => new Response("", { status: 404 })).find(song, 1_000)).toEqual([]);
    await expect(lrclibProvider(async () => new Response("", { status: 429 })).find(song, 1_000)).rejects.toThrow();
    const fetcher = vi.fn();
    expect(await lrclibProvider(fetcher).find({ ...song, artist: "" }, 1_000)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

async function lyrics() {
  const outside = vi.fn(async () => Response.json({ syncedLyrics: "[00:02.00] found line" }));
  vi.stubGlobal("fetch", outside);
  const s = await station();
  const track = await s.addTrack(1);
  const words = async (id = track) => (await (await s.call(`/api/modules/lyrics/words?trackId=${id}`)).json<{ lines: unknown }>()).lines;
  const put = (text: string, as = "admin") => s.call("/api/modules/lyrics/track", { method: "PUT", as, body: { trackId: track, text } });
  const remove = (lookAgain: boolean) => s.call("/api/modules/lyrics/track/remove", { method: "POST", as: "admin", body: { trackId: track, lookAgain } });
  return { ...s, track, outside, words, put, remove };
}

describe("lyrics on the server", () => {
  it("asks outside once per track and keeps the answer", async () => {
    const t = await lyrics();
    expect(await t.words()).toEqual([{ atMs: 2_000, text: "found line" }]);
    expect(await t.words()).toEqual([{ atMs: 2_000, text: "found line" }]);
    expect(t.outside).toHaveBeenCalledTimes(1);
  });

  it("lets nobody keep an answer with no words, and lets them keep the words", async () => {
    const t = await lyrics();
    const cached = async () => (await t.call(`/api/modules/lyrics/words?trackId=${t.track}`)).headers.get("cache-control");
    let release = () => {};
    t.outside.mockImplementation(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return Response.json({ plainLyrics: "late" });
    });
    const first = cached();
    await vi.waitFor(() => expect(t.outside).toHaveBeenCalled());
    expect(await cached()).toBe("no-store");
    release();
    expect(await first).toBe("public, max-age=300");
  });

  it("lets caches keep the words as long as the admin says", async () => {
    const t = await lyrics();
    const cached = async (cacheSeconds: number) => {
      await t.services.settings.write(lyricsSettings, { ...lyricsSettings.defaults, cacheSeconds });
      return (await t.call(`/api/modules/lyrics/words?trackId=${t.track}`)).headers.get("cache-control");
    };
    expect(await cached(30)).toBe("public, max-age=30");
    expect(await cached(0)).toBe("no-store");
  });

  it("waits before asking again after nothing was found or the source failed", async () => {
    const t = await lyrics();
    t.outside.mockImplementation(async () => new Response("", { status: 503 }));
    await t.words();
    await t.words();
    expect(t.outside).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 31 * 60_000);
    t.outside.mockImplementation(async () => new Response("", { status: 404 }));
    await t.words();
    vi.setSystemTime(Date.now() + 29 * 86_400_000);
    await t.words();
    expect(t.outside).toHaveBeenCalledTimes(2);
  });

  it("asks nothing when switched off, for an unknown track or for a jingle", async () => {
    const t = await lyrics();
    const jingle = await t.addTrack(2, { jingle: true });
    expect(await t.words(jingle)).toEqual([]);
    expect(await t.words("nothing")).toEqual([]);
    await t.services.settings.write(lyricsSettings, { ...lyricsSettings.defaults, useLrclib: false });
    expect(await t.words()).toEqual([]);
    expect(t.outside).not.toHaveBeenCalled();
  });

  it("uses an uploaded file, keeps a removal, and looks again when asked", async () => {
    const t = await lyrics();
    expect((await t.put("[00:01.00] mine")).status).toBe(200);
    expect(await t.words()).toEqual([{ atMs: 1_000, text: "mine" }]);
    await t.remove(false);
    expect(await t.words()).toEqual([]);
    expect(t.outside).not.toHaveBeenCalled();
    await t.remove(true);
    expect(await t.words()).toEqual([{ atMs: 2_000, text: "found line" }]);
  });

  it("hands out no words for a taken-down song, and has them again once it is back", async () => {
    const t = await lyrics();
    await t.put("[00:01.00] mine");
    await t.services.usage.database.execute("UPDATE tracks SET blocked = 1");
    expect(await t.words()).toEqual([]);
    await t.services.usage.database.execute("UPDATE tracks SET blocked = 0");
    expect(await t.words()).toEqual([{ atMs: 1_000, text: "mine" }]);
  });

  it("hands out no words for a song in a playlist in Jingle Mode", async () => {
    const t = await lyrics();
    await t.put("[00:01.00] mine");
    const db = t.services.usage.database;
    await db.execute("INSERT INTO playlists (id, name, mode, weight, enabled, jingle_mode, created_at_utc_ms) VALUES ('j', 'Idents', 'general', 1, 1, 1, 1)");
    await db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('j', ?, 0)", [t.track]);
    expect(await t.words()).toEqual([]);
  });

  it("refuses an empty or oversized file and anyone who is not an admin", async () => {
    const t = await lyrics();
    expect((await t.put("  ")).status).toBe(400);
    await t.services.settings.write(lyricsSettings, { ...lyricsSettings.defaults, maxCharacters: 1_000 });
    expect((await t.put("a".repeat(1_001))).status).toBe(400);
    expect((await t.put("words", "dj")).status).toBe(403);
    expect((await t.call(`/api/modules/lyrics/track?trackId=${t.track}`)).status).toBe(401);
  });
});
