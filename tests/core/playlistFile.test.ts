import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { baseName, isPlaylistFileName, matchEntries, parsePlaylistFile, playlistNameOf } from "../../core";

describe("baseName", () => {
  it("takes the last part of a location, whatever the separator", () => {
    expect(baseName("C:\\Music\\Artist\\Song.mp3")).toBe("Song.mp3");
    expect(baseName("/home/me/music/Song.mp3")).toBe("Song.mp3");
    expect(baseName("file:///home/me/Song.mp3")).toBe("Song.mp3");
    expect(baseName("Song.mp3")).toBe("Song.mp3");
    expect(baseName("folder/")).toBe("");
    expect(baseName("   ")).toBe("");
  });
  it("names a playlist after its file", () => {
    expect(playlistNameOf("Morning mix.m3u")).toBe("Morning mix");
    expect(playlistNameOf("C:\\lists\\Night.M3U8")).toBe("Night");
    expect(playlistNameOf("Mix.pls")).toBe("Mix");
    expect(playlistNameOf("Mix.txt")).toBe("Mix.txt");
    expect(isPlaylistFileName("a.PLS")).toBe(true);
    expect(isPlaylistFileName("a.mp3")).toBe(false);
  });
});

describe("M3U", () => {
  const FILE = "\uFEFF#EXTM3U\r\n#EXTINF:215,Artist - Song One\r\nmusic/one.mp3\r\n\r\n# a comment\r\n#EXTINF:-1,Live thing\r\nC:\\x\\two.mp3\r\nthree.m4a\r\n";
  it("reads locations, titles and lengths, and a bare list works too", () => {
    const parsed = parsePlaylistFile(FILE, 100);
    expect(parsed.entries).toEqual([
      { location: "music/one.mp3", fileName: "one.mp3", title: "Artist - Song One", seconds: 215 },
      { location: "C:\\x\\two.mp3", fileName: "two.mp3", title: "Live thing", seconds: null },
      { location: "three.m4a", fileName: "three.m4a", title: null, seconds: null },
    ]);
    expect(parsed.skipped).toBe(0);
    expect(parsePlaylistFile("a.mp3\nb.mp3", 100).entries.map((e) => e.fileName)).toEqual(["a.mp3", "b.mp3"]);
  });
  it("an info line describes only the location right after it", () => {
    const parsed = parsePlaylistFile("#EXTINF:10,First\na.mp3\nb.mp3", 100);
    expect(parsed.entries.map((e) => e.title)).toEqual(["First", null]);
  });
  it("skips web addresses and empty names, and never follows them", () => {
    const parsed = parsePlaylistFile("http://example.com/a.mp3\nhttps://x/y\nftp://h/z\nfolder/\nok.mp3", 100);
    expect(parsed.entries.map((e) => e.fileName)).toEqual(["ok.mp3"]);
    expect(parsed.skipped).toBe(4);
  });
  it("keeps at most the limit and says it cut the rest", () => {
    const text = Array.from({ length: 5 }, (_, i) => `${i}.mp3`).join("\n");
    const parsed = parsePlaylistFile(text, 3);
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.truncated).toBe(true);
    expect(parsePlaylistFile(text, 5).truncated).toBe(false);
    expect(parsePlaylistFile(text, 0).entries).toEqual([]);
  });
});

describe("hostile input", () => {
  it("reads a very long line quickly", () => {
    const started = Date.now();
    parsePlaylistFile(`#EXTINF:${" ".repeat(200_000)}x\na.mp3`, 10);
    parsePlaylistFile(`[playlist]${" ".repeat(200_000)}x\nFile1=a.mp3`, 10);
    parsePlaylistFile(`File1${" ".repeat(200_000)}=x`, 10);
    parsePlaylistFile(`#EXTINF:${"1".repeat(200_000)},${",".repeat(100_000)}\n${"a".repeat(200_000)}`, 10);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
  it("keeps file:// entries as files, decoding their escapes, and still skips other web addresses", () => {
    const parsed = parsePlaylistFile("file:///home/me/My%20Song.mp3\nfile:///bad%ZZ.mp3\nhttp://x/a.mp3", 10);
    expect(parsed.entries.map((e) => e.fileName)).toEqual(["My Song.mp3", "bad%ZZ.mp3"]);
    expect(parsed.skipped).toBe(1);
  });
  it("reads length and title from extended info lines in odd shapes", () => {
    const parsed = parsePlaylistFile("#extinf: 12.7 , Title, with comma \na.mp3\n#EXTINF:abc\nb.mp3\n#EXTINF:5\nc.mp3", 10);
    expect(parsed.entries.map((e) => [e.title, e.seconds])).toEqual([["Title, with comma", 12], [null, null], [null, 5]]);
  });
});

describe("PLS", () => {
  const FILE = "[playlist]\nNumberOfEntries=3\nFile2=b.mp3\nTitle2=Second\nLength2=100\nFile1=C:\\a.mp3\nTitle1=First\nLength1=-1\nFile3=http://x/y.mp3\nVersion=2\n";
  it("orders by number, reads titles and lengths, and skips web addresses", () => {
    const parsed = parsePlaylistFile(FILE, 100);
    expect(parsed.entries).toEqual([
      { location: "C:\\a.mp3", fileName: "a.mp3", title: "First", seconds: null },
      { location: "b.mp3", fileName: "b.mp3", title: "Second", seconds: 100 },
    ]);
    expect(parsed.skipped).toBe(1);
  });
  it("judges the kind from the text, not the name, and ignores entries with no file", () => {
    expect(parsePlaylistFile("[Playlist]\nTitle1=Only a title\nFile2=x.mp3", 10).entries.map((e) => e.fileName)).toEqual(["x.mp3"]);
  });
});

describe("matchEntries", () => {
  const entries = parsePlaylistFile("a.mp3\nB.MP3\nmissing.mp3\nA.mp3\nc.mp3", 100).entries;
  it("matches by file name ignoring case, keeps order, drops repeats and names what is missing", () => {
    const match = matchEntries(entries, [
      { fileName: "b.mp3", trackId: "tb" },
      { fileName: "folder/a.mp3", trackId: "ta" },
    ]);
    expect(match).toEqual({ trackIds: ["ta", "tb"], missing: ["missing.mp3", "c.mp3"], repeats: 1 });
  });
  it("gives a shared name to the first file and handles nothing added", () => {
    expect(matchEntries(entries, [{ fileName: "a.mp3", trackId: "1" }, { fileName: "A.mp3", trackId: "2" }]).trackIds).toEqual(["1"]);
    expect(matchEntries(entries, []).missing).toHaveLength(5);
    expect(matchEntries([], [{ fileName: "a.mp3", trackId: "1" }])).toEqual({ trackIds: [], missing: [], repeats: 0 });
  });
});

describe("any text", () => {
  it("never throws, respects the limit, and only gives usable entries", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.integer({ min: 0, max: 20 }), (text, limit) => {
        const parsed = parsePlaylistFile(text, limit);
        expect(parsed.entries.length).toBeLessThanOrEqual(limit);
        for (const entry of parsed.entries) {
          expect(entry.fileName).not.toBe("");
          expect(entry.fileName).not.toMatch(/[\\/]/);
          expect(entry.location).not.toMatch(/^[a-z][a-z0-9+.-]{1,15}:\/\//i);
        }
      }),
      { numRuns: 300 },
    );
  });
});
