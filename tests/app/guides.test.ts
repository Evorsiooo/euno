import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sectionOf } from "../../app/entities/guides/sections";
import { parseNotes } from "../../app/entities/markdown/parse";
import { releaseSentence } from "../../app/entities/markdown/summary";
import { accountIdFrom, addedDetails } from "../../app/features/storage/model/addedDetails";

const setup = readFileSync("docs/setup.md", "utf8");

/** Every section a screen asks for by title. */
const SHOWN = [
  "Name your station",
  "Choose your limits",
  "Turn on the bot check",
  "Sign in with another account",
  "Finish the checklist",
  "Set up live voice",
  "Use your own web address",
  "Add storage for your music",
];

describe("guides", () => {
  it("finds every section a screen shows in docs/setup.md", () => {
    for (const title of SHOWN) expect(sectionOf(setup, title), title).not.toBe("");
    expect(sectionOf(setup, "No such section")).toBe("");
    expect(sectionOf("## A\none\n\n### Sub\ntwo\n## B\nthree", "A")).toBe("one\n\n### Sub\ntwo");
  });

  it("reads numbered lists and code to copy", () => {
    expect(parseNotes("1. one\n2. two\n\n```json\n[1]\n  [2]\n```")).toEqual([
      { kind: "list", ordered: true, start: 1, items: [[{ kind: "text", text: "one" }], [{ kind: "text", text: "two" }]] },
      { kind: "code", text: "[1]\n  [2]" },
    ]);
    expect(parseNotes("```\nnever closed")).toEqual([{ kind: "code", text: "never closed" }]);
  });
});

describe("the sentence about a release", () => {
  it("is the first sentence of the summary at the top of the notes, else the title, never a listed change", () => {
    expect(releaseSentence("## What's new\n\nA **new** look. And more.", "v1.2.0")).toBe("A new look.");
    expect(releaseSentence("- Faster start", "v1.2.0")).toBeNull();
    expect(releaseSentence("- Faster start\n\nThanks.", "Euno 1.2.0")).toBeNull();
    expect(releaseSentence("A calmer look.\n\n- Faster start", "v1.2.0")).toBe("A calmer look.");
    expect(releaseSentence("", "Backups and a song trash")).toBe("Backups and a song trash.");
    expect(releaseSentence("", "v1.2.0")).toBeNull();
    expect(releaseSentence("", "Version 2")).toBeNull();
    expect(releaseSentence(`${"word ".repeat(100)}.`, "x")!.length).toBeLessThanOrEqual(201);
  });
});

describe("adding a storage", () => {
  const form = { name: "R2", accountId: "abc123", endpointUrl: "", region: "", bucket: "music", publicUrl: "https://m.example.com", accessKeyId: "id", secretAccessKey: "secret" };

  it("builds Cloudflare R2's address from the account ID, pasted as it may be", () => {
    for (const typed of ["abc123", " abc123 ", "https://abc123.r2.cloudflarestorage.com", "https://abc123.r2.cloudflarestorage.com/music"]) expect(accountIdFrom(typed)).toBe("abc123");
    for (const bad of ["https://evil.example", "a b", "abc.example.com", ""]) expect(accountIdFrom(bad)).toBeNull();
    const sent = addedDetails("r2", form);
    expect(sent).toMatchObject({ endpointUrl: "https://abc123.r2.cloudflarestorage.com", region: "auto", bucket: "music" });
    expect(sent).not.toHaveProperty("accountId");
  });

  it("asks for every field of the chosen kind", () => {
    expect(addedDetails("r2", { ...form, bucket: " " })).toBeNull();
    expect(addedDetails("s3", form)).toBeNull();
    expect(addedDetails("s3", { ...form, endpointUrl: "https://s3.example.com", region: "eu" })).toMatchObject({ region: "eu" });
  });
});
