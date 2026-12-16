import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Words a visitor must never read in an error (ADR 0004, decision 6): internals, vendors, and hints of hidden paths. */
const FORBIDDEN =
  /stack|trace|\bsql\b|select |insert |\btable\b|column|database|\bd1\b|durable|cloudflare|\br2\b|daily|livekit|turso|libsql|secret|env\b|password_hash|emergency|super-?user|backdoor|debug|internal|exception|\.ts\b|\/api\//i;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
  });
}

describe("answers a visitor can read", () => {
  const messages = sourceFiles("worker").flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/jsonError\(\s*[\w.]+,\s*"([A-Z_]+)",\s*"([^"]+)"/g)].map((m) => ({ file, code: m[1] ?? "", text: m[2] ?? "" })),
  );

  it("finds the messages to scan", () => {
    expect(messages.length).toBeGreaterThan(10);
  });

  it("never names internals, vendors, or hidden paths in a message", () => {
    // Codes such as INTERNAL_ERROR are stable machine names that clients branch on; the text is what a person reads.
    for (const { file, text } of messages) {
      expect(text, file).not.toMatch(FORBIDDEN);
    }
  });

  it("keeps sign-in, setup and reset failures short and generic", () => {
    const account = messages.filter((m) => m.file.endsWith("accounts.ts"));
    const allowed = new Set(["Invalid request parameters", "Not found", "Change failed.", "Change not allowed.", "Create failed.", "Reset failed.", "Service unavailable", "Setup failed.", "Sign-in failed."]);
    expect(account.length).toBeGreaterThan(5);
    for (const { text } of account) {
      expect(allowed.has(text), text).toBe(true);
    }
  });

  it("builds every error answer with jsonError, so none escapes the scan", () => {
    const outside = sourceFiles("worker").filter(
      (file) => /ok:\s*false/.test(readFileSync(file, "utf8")) && !/routeSteps\.ts$|httpPolicy\.ts$/.test(file),
    );
    expect(outside).toEqual([]);
  });
});
