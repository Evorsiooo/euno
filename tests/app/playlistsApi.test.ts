import { describe, expect, it } from "vitest";
import { bodyOf, clock, formProblem, listFromAnswer, modeText, NEW_FORM, outcomeOf, tracksFromAnswer, type Limits } from "../../app/features/playlists/model/playlistsApi";

const LIMITS: Limits = { maxPlaylists: 200, maxNameLength: 10, maxOncePerSongs: 100, maxOncePerMinutes: 1440, maxWeight: 5, maxTracksPerChange: 50 };
const form = (over: Partial<typeof NEW_FORM> = {}) => ({ ...NEW_FORM, name: "Mix", ...over });

describe("formProblem", () => {
  it("accepts a plain form and the edges of every limit", () => {
    expect(formProblem(form(), LIMITS)).toBeNull();
    expect(formProblem(form({ name: "x".repeat(10) }), LIMITS)).toBeNull();
    expect(formProblem(form({ weight: "5" }), LIMITS)).toBeNull();
    expect(formProblem(form({ mode: "once_per_x_songs", interval: "2" }), LIMITS)).toBeNull();
    expect(formProblem(form({ mode: "once_per_x_songs", interval: "100" }), LIMITS)).toBeNull();
    expect(formProblem(form({ mode: "once_per_x_minutes", interval: "1" }), LIMITS)).toBeNull();
  });
  it("names the field that is wrong", () => {
    expect(formProblem(form({ name: "  " }), LIMITS)?.field).toBe("name");
    expect(formProblem(form({ name: "x".repeat(11) }), LIMITS)?.field).toBe("name");
    expect(formProblem(form({ weight: "0" }), LIMITS)?.field).toBe("weight");
    expect(formProblem(form({ weight: "6" }), LIMITS)?.field).toBe("weight");
    expect(formProblem(form({ weight: "1.5" }), LIMITS)?.field).toBe("weight");
    expect(formProblem(form({ mode: "once_per_x_songs", interval: "1" }), LIMITS)?.field).toBe("interval");
    expect(formProblem(form({ mode: "once_per_x_songs", interval: "101" }), LIMITS)?.field).toBe("interval");
    expect(formProblem(form({ mode: "once_per_x_minutes", interval: "" }), LIMITS)?.field).toBe("interval");
    expect(formProblem(form({ mode: "once_per_x_minutes", interval: "1441" }), LIMITS)?.field).toBe("interval");
  });
  it("ignores a weight outside general rotation and an interval outside the once modes", () => {
    expect(formProblem(form({ mode: "sequential", weight: "abc", interval: "abc" }), LIMITS)).toBeNull();
  });
});

describe("bodyOf", () => {
  it("sends the interval only for the once modes and keeps the saved weight elsewhere", () => {
    expect(bodyOf(form({ mode: "once_per_x_songs", interval: " 5 ", weight: "9" }), null, 3)).toEqual({ name: "Mix", mode: "once_per_x_songs", interval: 5, weight: 3, jingleMode: false, enabled: true });
    expect(bodyOf(form({ weight: "4", interval: "7" }), "id1", 3)).toEqual({ id: "id1", name: "Mix", mode: "general", interval: null, weight: 4, jingleMode: false, enabled: true });
  });
  it("keeps a fallback on", () => {
    expect(bodyOf(form({ mode: "fallback", enabled: false }), null, 1).enabled).toBe(true);
  });
});

describe("answers", () => {
  const limits = { maxPlaylists: 1, maxNameLength: 2, maxOncePerSongs: 3, maxOncePerMinutes: 4, maxWeight: 5, maxTracksPerChange: 6 };
  const item = { id: "a", name: "A", mode: "general", interval: null, weight: 1, jingleMode: true, enabled: false, trackCount: 2 };
  it("reads a good list and refuses a wrong shape", () => {
    expect(listFromAnswer({ playlists: [item], limits })?.playlists[0]).toEqual({ id: "a", name: "A", mode: "general", interval: null, weight: 1, jingleMode: true, enabled: false, trackCount: 2 });
    expect(listFromAnswer({ playlists: [{ ...item, mode: "nonsense" }], limits })).toBeNull();
    expect(listFromAnswer({ playlists: [item], limits: { ...limits, maxWeight: "x" } })).toBeNull();
    expect(listFromAnswer({ playlists: "no", limits })).toBeNull();
    expect(listFromAnswer(null)).toBeNull();
  });
  it("reads tracks and the continue marker", () => {
    const track = { id: "t", title: "T", artist: "A", durationMs: 1000, isJingle: true };
    expect(tracksFromAnswer({ tracks: [track], next: "1.x" })).toEqual({ tracks: [track], next: "1.x" });
    expect(tracksFromAnswer({ tracks: [], next: null })?.next).toBeNull();
    expect(tracksFromAnswer({ tracks: [{ ...track, durationMs: "1" }], next: null })).toBeNull();
    expect(tracksFromAnswer({ tracks: [], next: 5 })).toBeNull();
  });
  it("maps answers to outcomes without using the server's words", () => {
    expect(outcomeOf(null)).toBe("unavailable");
    expect(outcomeOf({ status: 200, body: null })).toBe("ok");
    expect(outcomeOf({ status: 429, body: null })).toBe("rate_limited");
    expect(outcomeOf({ status: 400, body: null })).toBe("invalid");
    expect(outcomeOf({ status: 404, body: null })).toBe("not_found");
    expect(outcomeOf({ status: 409, body: { error: { code: "LIMIT_REACHED" } } })).toBe("limit");
    expect(outcomeOf({ status: 409, body: { error: { code: "CONFLICT" } } })).toBe("conflict");
    expect(outcomeOf({ status: 500, body: null })).toBe("unavailable");
  });
});

describe("text helpers", () => {
  it("writes the mode and the length in words", () => {
    expect(modeText({ mode: "once_per_x_songs", interval: 5 })).toBe("Once per 5 songs");
    expect(modeText({ mode: "once_per_x_minutes", interval: 30 })).toBe("Once per 30 minutes");
    expect(modeText({ mode: "fallback", interval: null })).toBe("Fallback");
    expect(clock(225_000)).toBe("3:45");
    expect(clock(5_400)).toBe("0:05");
    expect(clock(-1)).toBe("0:00");
  });
});
