import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Euno's own code uses plain requests only, so it runs on hosts that cannot hold a connection open (ADR 0001). */
const OUR_CODE = ["app", "core", "hosts", "modules", "platform", "worker"];
const OPEN_CONNECTION = /\bnew WebSocket\b|\bWebSocketPair\b|\bEventSource\b|\bupgradeWebSocket\b|text\/event-stream/;

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|tsx|mjs|js)$/.test(entry.name) ? [path] : [];
  });
}

describe("no WebSocket or server-sent events", () => {
  it("is opened anywhere in our code", () => {
    const files = OUR_CODE.flatMap(sources);
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => OPEN_CONNECTION.test(readFileSync(file, "utf8")))).toEqual([]);
  });
});
