import { describe, expect, it } from "vitest";
import { EMBED_FALLBACK, embedFromAnswer, viewFromAnswer } from "../../app/features/embed-player/model/embedModel";

describe("viewFromAnswer", () => {
  it("reads a live answer", () => {
    expect(viewFromAnswer({ nowPlaying: { mode: "auto_dj", voiceLive: false, track: { title: "A", artist: "B" } } })).toEqual({ mode: "auto_dj", title: "A", artist: "B", voiceLive: false });
  });
  it("reads an offline answer with no track", () => {
    expect(viewFromAnswer({ nowPlaying: { mode: "offline", voiceLive: false, track: null } })).toEqual({ mode: "offline", title: null, artist: null, voiceLive: false });
  });
  it("rejects a wrong shape or an unknown mode", () => {
    expect(viewFromAnswer(null)).toBeNull();
    expect(viewFromAnswer({ nowPlaying: { mode: "weird", voiceLive: false } })).toBeNull();
    expect(viewFromAnswer({ nowPlaying: { mode: "live", voiceLive: "yes" } })).toBeNull();
  });
  it("treats blank or non-text title and artist as missing", () => {
    expect(viewFromAnswer({ nowPlaying: { mode: "live", voiceLive: true, track: { title: "  ", artist: 5 } } })).toMatchObject({ title: null, artist: null });
  });
});

describe("embedFromAnswer", () => {
  it("keeps the fallback for a missing or out-of-range value", () => {
    expect(embedFromAnswer(null)).toEqual(EMBED_FALLBACK);
    expect(embedFromAnswer({ settings: { embed: { pollIntervalSeconds: 1, theme: "neon" } } })).toEqual(EMBED_FALLBACK);
  });
  it("reads the station's values", () => {
    expect(embedFromAnswer({ settings: { embed: { pollIntervalSeconds: 30, theme: "dark" } } })).toEqual({ pollIntervalSeconds: 30, theme: "dark" });
  });
});

import { EMBED_GROUP } from "../../platform/settings/embedGroup";

describe("the frame's fallback values match the server's starting values", () => {
  it("is the same", () => {
    expect(EMBED_FALLBACK).toEqual({ pollIntervalSeconds: EMBED_GROUP.defaults.pollIntervalSeconds, theme: EMBED_GROUP.defaults.theme });
  });
  it("accepts the server's bounds and refuses just outside them", () => {
    expect(EMBED_GROUP.schema.safeParse({ pollIntervalSeconds: 5, theme: "dark" }).success).toBe(true);
    expect(EMBED_GROUP.schema.safeParse({ pollIntervalSeconds: 300, theme: "dark" }).success).toBe(true);
    expect(EMBED_GROUP.schema.safeParse({ pollIntervalSeconds: 4, theme: "dark" }).success).toBe(false);
    expect(embedFromAnswer({ settings: { embed: { pollIntervalSeconds: 4 } } }).pollIntervalSeconds).toBe(15);
    expect(embedFromAnswer({ settings: { embed: { pollIntervalSeconds: 301 } } }).pollIntervalSeconds).toBe(15);
  });
});
