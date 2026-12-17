import { describe, expect, it } from "vitest";
import { badFields, isWhole, rotationBody, rotationFromSettings, sameRotation } from "../../app/features/look-settings/model/rotation";

const GOOD = { trackSeparationMinutes: 240, artistSeparationMinutes: 60, albumSeparationMinutes: 0 };

describe("rotation form", () => {
  it("reads the group and refuses a wrong shape", () => {
    expect(rotationFromSettings(GOOD)).toEqual({ track: "240", artist: "60", album: "0" });
    expect(rotationFromSettings({ ...GOOD, albumSeparationMinutes: "0" })).toBeNull();
    expect(rotationFromSettings({ ...GOOD, trackSeparationMinutes: 1.5 })).toBeNull();
    expect(rotationFromSettings({})).toBeNull();
    expect(rotationFromSettings(null)).toBeNull();
  });
  it("accepts whole numbers only", () => {
    for (const ok of ["0", "5", " 12 ", "123456789"]) expect(isWhole(ok)).toBe(true);
    for (const bad of ["", " ", "-1", "1.5", "1e3", "abc", "1234567890"]) expect(isWhole(bad)).toBe(false);
  });
  it("names every wrong field and builds the body from the right ones", () => {
    expect(badFields({ track: "1", artist: "x", album: "" })).toEqual(["artist", "album"]);
    expect(badFields({ track: "1", artist: "2", album: "3" })).toEqual([]);
    expect(rotationBody({ track: " 10 ", artist: "0", album: "3" })).toEqual({ trackSeparationMinutes: 10, artistSeparationMinutes: 0, albumSeparationMinutes: 3 });
  });
  it("tells a changed form from the saved one", () => {
    expect(sameRotation({ track: "1", artist: "2", album: "3" }, { track: "1", artist: "2", album: "3" })).toBe(true);
    expect(sameRotation({ track: "1", artist: "2", album: "3" }, { track: "1", artist: "2", album: "4" })).toBe(false);
  });
});
