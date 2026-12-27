import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { releaseSentence } from "../../app/entities/markdown/summary";
import { isNewer } from "../../core/updates/semver";
import { APP_VERSION } from "../../core/updates/version";
import { releaseFrom } from "../../scripts/release-notes.mjs";

describe("RELEASE_NOTES.md", () => {
  it("names a version and opens with the sentence Admin shows", () => {
    const release = releaseFrom(readFileSync("RELEASE_NOTES.md", "utf8"));
    expect(release).not.toBeNull();
    // Never ahead of the code: the release is published from the commit that raises the version.
    expect(isNewer(release!.version, APP_VERSION)).toBe(false);
    expect(release!.notes).not.toMatch(/^[-*#]/);
    expect(releaseSentence(release!.notes, release!.title)).not.toBeNull();
  });

  it("is read from its first line", () => {
    expect(releaseFrom("# Euno 1.2.0: Summer\r\n\r\nA calmer look.\n\n- One\n")).toEqual({ title: "Euno 1.2.0: Summer", version: "1.2.0", notes: "A calmer look.\n\n- One" });
    expect(releaseFrom("A calmer look.")).toBeNull();
    expect(releaseFrom("# Version 2\n\nText")).toBeNull();
  });
});
