import { TEST_HTTP_POLICY } from "../worker/support/httpPolicy";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createEunoClient } from "../../packages/client/src";
import { registerRoutes, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";

type TestBindings = Record<string, never>;

const publicDeps: RouteRuntimeDeps<TestBindings> = {
  authenticate: async () => ({ authenticated: false, principal: null }),
  checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
  recheckPrincipal: async (p) => p, resolveHttpPolicy: TEST_HTTP_POLICY,
  deriveActorKey: async () => "anon:test",
};

function createTestApiApp() {
  const app = new Hono<{ Bindings: TestBindings }>();
  registerRoutes(app, createApiRoutes<TestBindings>(), publicDeps);
  return app;
}

describe("@euno/client headless SDK", () => {
  it("fetches /api/health and classifies HTTP, NETWORK, INVALID_RESPONSE, ABORTED, and TIMEOUT errors", async () => {
    const app = createTestApiApp();

    const client = createEunoClient({
      baseUrl: "http://localhost",
      channelId: "studio-a",
      fetchImpl: async (input, init) => app.request(input, init),
    });

    const health = await client.getHealth();
    expect(health.ok).toBe(true);
    expect(health).not.toHaveProperty("channelId");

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

  it("fetches /api/clock with no-store and classifies HTTP, INVALID_RESPONSE, ABORTED, and TIMEOUT errors", async () => {
    const app = createTestApiApp();
    let seenCache: RequestCache | undefined;

    const client = createEunoClient({
      baseUrl: "http://localhost",
      channelId: "studio-a",
      fetchImpl: async (input, init) => {
        seenCache = init?.cache;
        return app.request(input, init);
      },
    });

    const clock = await client.getClock();
    expect(seenCache).toBe("no-store");
    expect(clock.ok).toBe(true);
    expect(clock.channelId).toBe("studio-a");
    expect(Number.isFinite(clock.serverTimeUtcMs)).toBe(true);

    const httpClient = createEunoClient({
      baseUrl: "http://localhost",
      fetchImpl: async () => new Response("fail", { status: 502 }),
    });
    await expect(httpClient.getClock()).rejects.toMatchObject({
      name: "EunoClientError",
      code: "HTTP",
      status: 502,
    });

    const badJsonClient = createEunoClient({
      baseUrl: "http://localhost",
      fetchImpl: async () => new Response("not-json", { status: 200 }),
    });
    await expect(badJsonClient.getClock()).rejects.toMatchObject({
      name: "EunoClientError",
      code: "INVALID_RESPONSE",
    });

    const badShapeClient = createEunoClient({
      baseUrl: "http://localhost",
      fetchImpl: async () => new Response(JSON.stringify({ ok: true, channelId: "a" }), { status: 200 }),
    });
    await expect(badShapeClient.getClock()).rejects.toMatchObject({
      name: "EunoClientError",
      code: "INVALID_RESPONSE",
    });

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(client.getClock(preAborted.signal)).rejects.toMatchObject({
      name: "EunoClientError",
      code: "ABORTED",
    });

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
      const timeoutPromise = expect(slowClient.getClock()).rejects.toMatchObject({
        name: "EunoClientError",
        code: "TIMEOUT",
      });
      await vi.advanceTimersByTimeAsync(600);
      await timeoutPromise;
    } finally {
      vi.useRealTimers();
    }
  });

  it("syncClock selects lowest-RTT snapshot, tolerates partial failures, and returns null when unusable", async () => {
    let monoNow = 1_000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => monoNow);
    try {
      const rtts = [120, 20, 80];
      const serverTimes = [1_700_000_001_060, 1_700_000_002_130, 1_700_000_003_180];
      let index = 0;
      const bestClient = createEunoClient({
        baseUrl: "http://localhost",
        channelId: "studio-a",
        fetchImpl: async () => {
          const current = index;
          index += 1;
          monoNow += rtts[current] ?? 50;
          return Response.json({
            ok: true,
            channelId: "studio-a",
            serverTimeUtcMs: serverTimes[current] ?? 1_700_000_000_000,
          });
        },
      });

      const snapshot = await bestClient.syncClock(3);
      expect(snapshot).toEqual({
        rttMs: 20,
        anchoredAtMonoMs: 1_140,
        offsetMs: 1_700_000_002_130 - 1_130,
      });

      let partialIdx = 0;
      const partialClient = createEunoClient({
        baseUrl: "http://localhost",
        channelId: "studio-a",
        fetchImpl: async () => {
          partialIdx += 1;
          if (partialIdx === 1) {
            return new Response("busy", { status: 503 });
          }
          if (partialIdx === 3) {
            return new Response("{bad", { status: 200 });
          }
          monoNow += 40;
          return Response.json({
            ok: true,
            channelId: "studio-a",
            serverTimeUtcMs: 1_700_000_010_000,
          });
        },
      });
      const partialSnapshot = await partialClient.syncClock(3);
      expect(partialSnapshot).toMatchObject({ rttMs: 40 });

      const allFailClient = createEunoClient({
        baseUrl: "http://localhost",
        fetchImpl: async () => new Response("down", { status: 500 }),
      });
      await expect(allFailClient.syncClock(3)).resolves.toBeNull();
      await expect(allFailClient.syncClock(0)).resolves.toBeNull();
      await expect(allFailClient.syncClock(Number.NaN)).resolves.toBeNull();

      const highRttClient = createEunoClient({
        baseUrl: "http://localhost",
        fetchImpl: async () => {
          monoNow += 5_001;
          return Response.json({
            ok: true,
            channelId: "default",
            serverTimeUtcMs: 1_700_000_020_000,
          });
        },
      });
      await expect(highRttClient.syncClock(2)).resolves.toBeNull();

      const aborted = new AbortController();
      aborted.abort();
      await expect(bestClient.syncClock(2, aborted.signal)).rejects.toMatchObject({
        name: "EunoClientError",
        code: "ABORTED",
      });
    } finally {
      perfSpy.mockRestore();
    }
  });
});
