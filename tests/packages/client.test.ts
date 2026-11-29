import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createEunoClient } from "../../packages/client/src";
import { registerRoutes, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";

type TestBindings = Record<string, never>;

const publicDeps: RouteRuntimeDeps<TestBindings> = {
  authenticate: async () => ({ authenticated: false, principal: null }),
  checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
  deriveActorKey: async () => "anon:test",
};

describe("@euno/client headless SDK", () => {
  it("fetches /api/health and classifies HTTP, NETWORK, INVALID_RESPONSE, ABORTED, and TIMEOUT errors", async () => {
    const app = new Hono<{ Bindings: TestBindings }>();
    registerRoutes(app, createApiRoutes<TestBindings>(), publicDeps);

    const client = createEunoClient({
      baseUrl: "http://localhost",
      channelId: "studio-a",
      fetchImpl: async (input, init) => app.request(input, init),
    });

    const health = await client.getHealth();
    expect(health.ok).toBe(true);
    expect(health.channelId).toBe("studio-a");

    const httpClient = createEunoClient({
      baseUrl: "http://localhost",
      fetchImpl: async () => new Response("nope", { status: 503 }),
    });
    await expect(httpClient.getHealth()).rejects.toMatchObject({
      name: "EunoClientError",
      code: "HTTP",
      status: 503,
    });

    const networkClient = createEunoClient({
      baseUrl: "http://localhost",
      fetchImpl: async () => {
        throw new TypeError("socket closed");
      },
    });
    await expect(networkClient.getHealth()).rejects.toMatchObject({
      name: "EunoClientError",
      code: "NETWORK",
      status: null,
    });

    const invalidShapeClient = createEunoClient({
      baseUrl: "http://localhost",
      fetchImpl: async () => new Response(JSON.stringify({ wrong: true }), { status: 200 }),
    });
    await expect(invalidShapeClient.getHealth()).rejects.toMatchObject({
      name: "EunoClientError",
      code: "INVALID_RESPONSE",
    });

    const invalidJsonClient = createEunoClient({
      baseUrl: "http://localhost",
      timeoutMs: Number.NaN,
      fetchImpl: async () => new Response("<html>not-json</html>", { status: 200 }),
    });
    await expect(invalidJsonClient.getHealth()).rejects.toMatchObject({
      name: "EunoClientError",
      code: "INVALID_RESPONSE",
    });

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(client.getHealth(preAborted.signal)).rejects.toMatchObject({
      name: "EunoClientError",
      code: "ABORTED",
    });

    const midFlightAbort = new AbortController();
    const midFlightClient = createEunoClient({
      baseUrl: "http://localhost",
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    });
    const pendingAbort = expect(midFlightClient.getHealth(midFlightAbort.signal)).rejects.toMatchObject({
      name: "EunoClientError",
      code: "ABORTED",
    });
    midFlightAbort.abort();
    await pendingAbort;

    vi.useFakeTimers();
    try {
      const slowClient = createEunoClient({
        baseUrl: "http://localhost",
        timeoutMs: 500,
        fetchImpl: (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Timed out", "AbortError"));
            });
          }),
      });
      const timeoutPromise = expect(slowClient.getHealth()).rejects.toMatchObject({
        name: "EunoClientError",
        code: "TIMEOUT",
      });
      await vi.advanceTimersByTimeAsync(600);
      await timeoutPromise;
    } finally {
      vi.useRealTimers();
    }
  });
});
