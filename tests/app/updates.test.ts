import { describe, expect, it } from "vitest";
import { inlinesOf, parseNotes } from "../../app/entities/markdown/parse";
import { safeLink } from "../../app/entities/markdown/safeLink";
import { updatesFromAnswer, updatesGroupFromSettings } from "../../app/features/updates/model/updates";

const release = { version: "1.1.0", name: "One", notes: "n", url: "https://example.com/r" };

describe("update answers", () => {
  it("reads the answer and the group, and refuses another shape", () => {
    expect(updatesFromAnswer({ current: "1.0.0", status: "ok", update: release, guideUrl: "https://example.com/g" })).toMatchObject({ update: release });
    expect(updatesFromAnswer({ current: "1.0.0", status: "ok", update: { ...release, url: "javascript:alert(1)" }, guideUrl: "http://x" })).toMatchObject({ update: null, guideUrl: null });
    expect(updatesFromAnswer({ current: "1.0.0", status: "odd" })).toBeNull();
    expect(updatesGroupFromSettings({ checkEnabled: false, repository: "a/b" })).toEqual({ raw: { checkEnabled: false, repository: "a/b" }, checkEnabled: false, repository: "a/b" });
    expect(updatesGroupFromSettings({})).toBeNull();
  });

  it("makes links only from https addresses", () => {
    expect(safeLink("https://example.com")).toBe("https://example.com");
    for (const bad of ["http://example.com", "javascript:alert(1)", "data:text/html,x", "/relative", 3, null]) expect(safeLink(bad)).toBeNull();
  });
});

describe("release notes", () => {
  it("reads headings, lists, paragraphs, bold, code and links", () => {
    const blocks = parseNotes("<!-- generated -->\n## What's new\n* **Faster** `start`\n- See [notes](https://example.com/n)\n\nFirst line\nsecond line https://example.com/x");
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "list", "paragraph"]);
    expect(blocks[1]).toEqual({
      kind: "list",
      items: [
        [{ kind: "bold", text: "Faster" }, { kind: "text", text: " " }, { kind: "code", text: "start" }],
        [{ kind: "text", text: "See " }, { kind: "link", text: "notes", href: "https://example.com/n" }],
      ],
    });
    expect(blocks[2]).toEqual({ kind: "paragraph", inlines: [{ kind: "text", text: "First line second line " }, { kind: "link", text: "https://example.com/x", href: "https://example.com/x" }] });
  });

  it("leaves HTML and unsafe links as plain text", () => {
    const hostile = '<img src=x onerror=alert(1)> [click](javascript:alert) [web](http://example.com)';
    const pieces = inlinesOf(hostile);
    expect(pieces.every((p) => p.kind === "text")).toBe(true);
    expect(pieces.map((p) => p.text).join("")).toBe(hostile);
  });

  it("stays quick on a long hostile line", () => {
    const started = Date.now();
    parseNotes(`${"[".repeat(20_000)}${"**a".repeat(5_000)}${"<!--".repeat(5_000)}`);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("bare links in release notes", () => {
  it("leave the sentence's punctuation out of the address", () => {
    expect(inlinesOf("See https://example.com/a.b.")).toEqual([
      { kind: "text", text: "See " },
      { kind: "link", text: "https://example.com/a.b", href: "https://example.com/a.b" },
      { kind: "text", text: "." },
    ]);
  });
});
