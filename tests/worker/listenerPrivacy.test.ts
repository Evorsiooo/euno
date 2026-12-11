import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

const SESSION = { SESSION_SECRET: "euno-session-secret-0123456789abcdef", IP_HASH_SALT: "salt-1" } as const;
const ADDRESS = "203.0.113.77";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
  });
}

afterEach(() => vi.restoreAllMocks());

describe("listener addresses are never stored or logged", () => {
  it("keeps the address out of rate-limit keys, answers and console output", async () => {
    const services = makeServices({ clientAddress: () => ADDRESS });
    const keys: string[] = [];
    const original = services.local.checkAndIncrementRateLimit.bind(services.local);
    vi.spyOn(services.local, "checkAndIncrementRateLimit").mockImplementation((request) => {
      keys.push(request.key);
      return original(request);
    });
    const logged: unknown[][] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args));
    }
    const app = createApp(services, parseAppConfig(SESSION));

    const seen: string[] = [];
    for (const [path, init] of [
      ["/api/clock", { method: "GET" }],
      ["/api/health", { method: "GET" }],
      ["/api/auth/sign-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "nobody", password: "wrong-password" }) }],
    ] as const) {
      const res = await app.request(`https://euno.test${path}`, init);
      seen.push(JSON.stringify([...res.headers.entries()]), await res.text());
    }

    expect(keys.length).toBeGreaterThan(0);
    expect(JSON.stringify([keys, seen, logged])).not.toContain(ADDRESS);
  });

  it("reads the client address in one place only", () => {
    const users = [...sourceFiles("worker"), ...sourceFiles("platform")].filter((file) => /clientAddress\(/.test(readFileSync(file, "utf8")));
    // Only the composition root may call it (it hashes the address); host entries supply the function.
    expect(users.map((f) => f.replaceAll("\\", "/"))).toEqual(["worker/app.ts"]);
  });
});

describe("a failing rate limiter", () => {
  it("answers with a generic 503 and no detail, instead of an unhandled error", async () => {
    const services = makeServices({ clientAddress: () => ADDRESS });
    vi.spyOn(services.local, "checkAndIncrementRateLimit").mockRejectedValue(new Error("secret internal detail"));
    const app = createApp(services, parseAppConfig(SESSION));
    const res = await app.request("https://euno.test/api/auth/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "nobody", password: "wrong-password" }),
    });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).toContain("Service unavailable");
    expect(text).not.toContain("secret internal detail");
  });
});

describe("a failing rate limiter on an open route", () => {
  it("lets the request through when the route says so", async () => {
    const { enforceRateLimit } = await import("../../worker/http/routeSteps");
    const deps = {
      deriveActorKey: async () => "k",
      checkRateLimit: async () => {
        throw new Error("down");
      },
    } as never;
    const base = { mode: "coordinator", scope: "t", maxRequests: 10, windowSeconds: 60 } as const;
    const request = new Request("https://euno.test/x");
    expect(await enforceRateLimit({ ...base, onLimiterFailure: "open" }, request, null, {}, deps)).toBeNull();
    expect((await enforceRateLimit(base, request, null, {}, deps))?.status).toBe(503);
  });
});
