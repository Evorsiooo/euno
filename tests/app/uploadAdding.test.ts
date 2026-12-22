import { describe, expect, it } from "vitest";
import { droppedFiles, type DroppedEntry } from "../../app/features/library-upload/model/droppedFiles";
import { ImportBook } from "../../app/features/library-upload/model/importBook";
import { overallProgress, timeLeft } from "../../app/features/library-upload/model/progress";
import type { FileRow } from "../../app/features/library-upload/model/types";

const fileEntry = (name: string): DroppedEntry => ({ name, isFile: true, isDirectory: false, file: (found) => found(new File(["x"], name)) });
/** A folder whose listing comes one child at a time, as a browser does with large folders. */
const folder = (name: string, ...children: DroppedEntry[]): DroppedEntry => ({
  name,
  isFile: false,
  isDirectory: true,
  createReader: () => {
    const left = [...children];
    return { readEntries: (found) => found(left.splice(0, 1)) };
  },
});
const drop = (entries: (DroppedEntry | null)[], files: File[] = []) => ({ items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })), files }) as unknown as DataTransfer;

describe("dropped folders", () => {
  it("takes the audio and playlist files inside, in name order, and any file dropped by itself", async () => {
    const found = await droppedFiles(drop([folder("music", fileEntry("10.mp3"), folder("b", fileEntry("x.flac"), fileEntry("cover.jpg")), fileEntry("2.mp3"), fileEntry("mix.m3u")), fileEntry("notes.txt")]));
    expect(found.map((file) => file.name)).toEqual(["2.mp3", "10.mp3", "x.flac", "mix.m3u", "notes.txt"]);
  });
  it("uses the plain list where the browser gives no entries", async () => {
    const plain = new File(["x"], "a.mp3");
    expect(await droppedFiles(drop([null], [plain]))).toEqual([plain]);
  });
});

const row = (id: string, status: FileRow["status"], percent: number | null = null): FileRow => ({ id, name: `${id}.mp3`, status, message: null, percent });

describe("overall progress and time left", () => {
  it("counts each file by the step it is at", () => {
    expect(overallProgress([])).toBe(0);
    expect(overallProgress([row("a", "done"), row("b", "waiting")])).toBe(0.5);
    expect(overallProgress([row("a", "uploading", 50)])).toBeCloseTo(0.6);
    expect(overallProgress([row("a", "failed"), row("b", "waiting")])).toBe(0);
  });
  it("says nothing for the first ten seconds, then how long at this pace", () => {
    expect(timeLeft(9_000, 0, 0.5)).toBeNull();
    expect(timeLeft(10_000, 0.2, 0.2)).toBeNull();
    expect(timeLeft(20_000, 0, 0.5)).toBe("Less than a minute left");
    expect(timeLeft(60_000, 0, 0.5)).toBe("About a minute left");
    expect(timeLeft(60_000, 0, 0.25)).toBe("About 3 minutes left");
  });
});

const LIMITS = { maxFileBytes: 1_000, maxEntries: 100, maxTracksPerChange: 50, maxNameLength: 100 };
const playlist = (text: string) => new File([text], "mix.m3u");
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function book() {
  let rows: FileRow[] = [];
  const tracks = new Map<string, string>();
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const reports: (readonly string[])[] = [];
  const working: boolean[] = [];
  const made = new ImportBook({
    rows: () => rows,
    trackIdOf: (id) => tracks.get(id) ?? null,
    limits: () => LIMITS,
    send: async (path, body) => {
      sent.push({ path, body: body as Record<string, unknown> });
      return { status: 200, body: path.endsWith("/save") ? { id: "p1" } : { added: (body as { trackIds: string[] }).trackIds.length } };
    },
    report: (lines) => reports.push(lines),
    working: (on) => working.push(on),
  });
  const change = async (next: FileRow[], finished: Record<string, string> = {}) => {
    rows = next;
    for (const [id, track] of Object.entries(finished)) tracks.set(id, track);
    made.check();
    await settle();
  };
  return { made, sent, reports, working, change };
}

describe("playlists waiting for their files", () => {
  it("runs once, when every file added with it has ended, and adds a retried file afterwards", async () => {
    const t = book();
    await t.change([row("a", "uploading"), row("b", "failed")]);
    t.made.add([playlist("a.mp3\nb.mp3")], ["a", "b"], ["a.mp3", "b.mp3"]);
    await settle();
    expect(t.sent).toEqual([]);
    await t.change([row("a", "done"), row("b", "failed")], { a: "ta" });
    await t.change([row("a", "done"), row("b", "failed")]);
    expect(t.sent.map((call) => call.path)).toEqual(["/api/admin/playlists/save", "/api/admin/playlists/tracks/add"]);
    await t.change([row("a", "done"), row("b", "done")], { b: "tb" });
    expect(t.sent.at(-1)).toEqual({ path: "/api/admin/playlists/tracks/add", body: { id: "p1", trackIds: ["tb"] } });
    expect(t.reports.at(-1)).toEqual(['Added 1 more track to "mix".']);
    expect(t.working.at(-1)).toBe(false);
    await t.change([row("a", "done"), row("b", "done")]);
    expect(t.sent).toHaveLength(3);
  });
  it("makes the playlist after a retry when nothing matched the first time", async () => {
    const t = book();
    await t.change([row("a", "failed")]);
    t.made.add([playlist("a.mp3")], ["a"], ["a.mp3"]);
    await settle();
    expect(t.sent).toEqual([]);
    await t.change([row("a", "done")], { a: "ta" });
    expect(t.sent.map((call) => call.path)).toEqual(["/api/admin/playlists/save", "/api/admin/playlists/tracks/add"]);
  });
  it("forgets a playlist once its failed rows are cleared", async () => {
    const t = book();
    await t.change([row("a", "failed")]);
    t.made.add([playlist("a.mp3")], ["a"], ["a.mp3"]);
    await settle();
    await t.change([]);
    await t.change([row("a", "done")], { a: "ta" });
    expect(t.sent).toEqual([]);
  });
});
