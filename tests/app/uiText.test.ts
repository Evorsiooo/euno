import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Words a visitor, listener or signed-out person must never read on screen (ADR 0004, decision 6): internals,
 * vendors, and hints of hidden paths. Screens behind an admin or DJ sign-in may name providers.
 */
const FORBIDDEN =
  /stack trace|\bsql\b|database|\bd1\b|durable object|cloudflare|\br2\b|\bdaily\b|livekit|turso|libsql|\bsecret|env var|emergency|super-?user|backdoor|debug|internal|exception|\/api\//i;

const PUBLIC_SCREENS = ["account", "auth", "embed-player", "home", "player", "replays", "schedule-public", "voice-listener"].map((name) => `app/features/${name}`);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(path) ? [path] : [];
  });
}

/** Text a person could read: JSX text, and strings that look like a sentence or a label. */
function wordsIn(file: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isJsxText(node)) found.push(node.text.trim());
    else if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && /^\s*[A-Z].*\s|[a-z] [a-z].*[.?!]/.test(node.text)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true));
  return found.filter((text) => text !== "");
}

describe("text on public screens", () => {
  const texts = [...PUBLIC_SCREENS, "app/shared/ui", "app/shells", "app/entities"].flatMap(sourceFiles).flatMap((file) => wordsIn(file).map((text) => ({ file, text })));

  it("finds the text to scan", () => {
    expect(texts.length).toBeGreaterThan(100);
    expect(texts.map((t) => t.text)).toContain("Sign in");
  });

  it("never names internals, vendors or hidden paths", () => {
    expect(texts.filter(({ text }) => FORBIDDEN.test(text))).toEqual([]);
  });
});
