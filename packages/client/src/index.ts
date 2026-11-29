/**
 * `@euno/client` headless TypeScript SDK skeleton (ADR 0003).
 *
 * Enables external websites (Cloudflare, Vercel, or static hosts) to connect
 * to a CORS-enabled `euno` control plane with bounded timeouts and typed errors.
 */

export interface EunoClientConfig {
  readonly baseUrl: string;
  readonly channelId?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export interface HealthStatusPayload {
  readonly ok: true;
  readonly service: "euno";
  readonly channelId: string;
  readonly serverTimeUtcMs: number;
}

export type ClientErrorCode = "TIMEOUT" | "ABORTED" | "NETWORK" | "HTTP" | "INVALID_RESPONSE";

export class EunoClientError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number | null;

  constructor(code: ClientErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "EunoClientError";
    this.code = code;
    this.status = status;
  }
}

export interface EunoClient {
  readonly baseUrl: string;
  readonly channelId: string;
  getHealth(signal?: AbortSignal): Promise<HealthStatusPayload>;
}

function isHealthPayload(value: unknown): value is HealthStatusPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const fields = new Map<string, unknown>(Object.entries(value));
  const ok = fields.get("ok");
  const service = fields.get("service");
  const channelId = fields.get("channelId");
  const serverTimeUtcMs = fields.get("serverTimeUtcMs");
  return (
    ok === true &&
    service === "euno" &&
    typeof channelId === "string" &&
    typeof serverTimeUtcMs === "number" &&
    Number.isFinite(serverTimeUtcMs)
  );
}

function resolveTimeoutMs(rawTimeoutMs: number | undefined): number {
  if (rawTimeoutMs === undefined || !Number.isFinite(rawTimeoutMs)) {
    return 8_000;
  }
  return Math.max(500, Math.trunc(rawTimeoutMs));
}

/**
 * Creates a headless `euno` client instance with bounded request timeouts.
 */
export function createEunoClient(config: EunoClientConfig): EunoClient {
  const normalizedBaseUrl = config.baseUrl.replace(/\/+$/, "");
  const channelId = config.channelId ?? "default";
  const timeoutMs = resolveTimeoutMs(config.timeoutMs);
  const fetchFn = config.fetchImpl ?? globalThis.fetch;

  async function getHealth(externalSignal?: AbortSignal): Promise<HealthStatusPayload> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = (): void => {
      controller.abort();
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        throw new EunoClientError("ABORTED", "Request aborted before start");
      }
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const url = `${normalizedBaseUrl}/api/health?channelId=${encodeURIComponent(channelId)}`;

    try {
      const response = await fetchFn(url, {
        method: "GET",
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new EunoClientError("HTTP", `Health request failed (${response.status})`, response.status);
      }

      let json: unknown;
      try {
        json = await response.json();
      } catch {
        throw new EunoClientError("INVALID_RESPONSE", "Malformed JSON in health response", response.status);
      }

      if (!isHealthPayload(json)) {
        throw new EunoClientError("INVALID_RESPONSE", "Unexpected health response shape", response.status);
      }
      return json;
    } catch (error) {
      if (error instanceof EunoClientError) {
        throw error;
      }
      if (timedOut) {
        throw new EunoClientError("TIMEOUT", `Health request timed out after ${timeoutMs}ms`);
      }
      if (controller.signal.aborted) {
        throw new EunoClientError("ABORTED", "Health request was aborted");
      }
      throw new EunoClientError("NETWORK", "Network error while contacting euno control plane");
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  return {
    baseUrl: normalizedBaseUrl,
    channelId,
    getHealth,
  };
}
