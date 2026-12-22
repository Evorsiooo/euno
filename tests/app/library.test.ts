import { describe, expect, it } from "vitest";
import { cueFromText, cueProblem, cuesFromTexts, cueText, lengthText } from "../../app/features/library/model/cues";
import { listPath, outcomeOf, pageFromAnswer } from "../../app/features/library/model/libraryApi";
import { deleteMessage, editMessage } from "../../app/features/library/model/messages";

const track = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Song",
  artist: "A",
  album: "B",
  durationMs: 180_000,
  cues: { startMs: null, introMs: 5_000, outroMs: null, endMs: 179_000 },
  isJingle: false,
  allowLoopMix: true,
};

describe("Library list requests and answers", () => {
  it("asks for nothing extra without a search or filter, and sends each part otherwise", () => {
    expect(listPath("", "all", null)).toBe("/api/admin/library");
    const q = new URL(listPath("a & b", "yes", "5.abc"), "https://x.test").searchParams;
    expect([q.get("search"), q.get("jingle"), q.get("after")]).toEqual(["a & b", "yes", "5.abc"]);
  });

  it("reads a page, and refuses an answer of another shape", () => {
    expect(pageFromAnswer({ ok: true, tracks: [track], next: "9.x" })?.next).toBe("9.x");
    expect(pageFromAnswer({ ok: true, tracks: [], next: null })).toEqual({ tracks: [], next: null, limits: null });
    expect(pageFromAnswer({ tracks: [{ ...track, durationMs: "long" }], next: null })).toBeNull();
    expect(pageFromAnswer({ tracks: [{ ...track, cues: { ...track.cues, introMs: -1 } }], next: null })).toBeNull();
    expect(pageFromAnswer({ tracks: "no", next: null })).toBeNull();
    expect(pageFromAnswer({ tracks: [], next: 4 })).toBeNull();
    expect(pageFromAnswer(null)).toBeNull();
  });

  it("maps every answer to one outcome", () => {
    expect(outcomeOf(null).kind).toBe("unavailable");
    expect(outcomeOf({ status: 200, body: { ok: true } }).kind).toBe("ok");
    expect(outcomeOf({ status: 429, body: null }).kind).toBe("rate_limited");
    expect(outcomeOf({ status: 400, body: { error: { code: "INVALID_INPUT" } } }).kind).toBe("invalid");
    expect(outcomeOf({ status: 404, body: { error: { code: "NOT_FOUND" } } }).kind).toBe("not_found");
    expect(outcomeOf({ status: 503, body: { error: { code: "SERVICE_UNAVAILABLE" } } }).kind).toBe("unavailable");
    expect(outcomeOf({ status: 500, body: "html" }).kind).toBe("unavailable");
  });

  it("words failures without naming anything internal", () => {
    for (const kind of ["invalid", "not_found", "rate_limited", "unavailable"] as const) {
      for (const text of [editMessage({ kind }), deleteMessage({ kind })]) expect(text).not.toMatch(/server|database|storage|bucket|route|api|\d{3}/i);
    }
  });
});

describe("cue point text", () => {
  it("shows milliseconds as seconds and reads them back", () => {
    expect(cueText(null)).toBe("");
    expect(cueText(12_500)).toBe("12.5");
    expect(cueFromText("12.5")).toBe(12_500);
    expect(cueFromText("12,5")).toBe(12_500);
    expect(cueFromText(" 3 ")).toBe(3_000);
    expect(cueFromText("")).toBeNull();
    expect(cueFromText("1.2345")).toBeUndefined();
    expect(cueFromText("-1")).toBeUndefined();
    expect(cueFromText("abc")).toBeUndefined();
  });

  it("round-trips every whole millisecond value shown", () => {
    for (const ms of [0, 1, 999, 1_000, 61_001, 3_599_999]) expect(cueFromText(cueText(ms))).toBe(ms);
  });

  it("refuses cues that go backwards, run past the track or are not numbers, and accepts gaps", () => {
    const base = { startMs: "", introMs: "", outroMs: "", endMs: "" };
    expect(cueProblem(base, 180_000)).toBeNull();
    expect(cueProblem({ ...base, introMs: "5", endMs: "170" }, 180_000)).toBeNull();
    expect(cueProblem({ ...base, introMs: "50", outroMs: "10" }, 180_000)).toMatch(/backwards/);
    expect(cueProblem({ ...base, endMs: "181" }, 180_000)).toMatch(/after the end/);
    expect(cueProblem({ ...base, endMs: "180" }, 180_000)).toBeNull();
    expect(cueProblem({ ...base, startMs: "x" }, 180_000)).toMatch(/seconds/);
    expect(cuesFromTexts({ startMs: "", introMs: "5", outroMs: "", endMs: "170.5" })).toEqual({ startMs: null, introMs: 5_000, outroMs: null, endMs: 170_500 });
  });

  it("writes track length as m:ss or h:mm:ss", () => {
    expect(lengthText(0)).toBe("0:00");
    expect(lengthText(59_600)).toBe("1:00");
    expect(lengthText(185_000)).toBe("3:05");
    expect(lengthText(3_725_000)).toBe("1:02:05");
  });
});

describe("track pictures", () => {
  const item = { id: "a", title: "T", artist: "", album: "", durationMs: 1, cues: { startMs: null, introMs: null, outroMs: null, endMs: null } };

  it("reads the picture address and date, and does without them", () => {
    const rows = pageFromAnswer({ tracks: [{ ...item, coverUrl: "https://x/c.png", createdAtUtcMs: 5 }, item], next: null })?.tracks;
    expect(rows?.map((row) => [row.coverUrl, row.createdAtUtcMs])).toEqual([["https://x/c.png", 5], [null, 0]]);
  });
});
