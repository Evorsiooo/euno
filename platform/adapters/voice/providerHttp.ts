import { VoiceTransportError } from "./VoiceTransportError";

/** The part of the `voice` settings an HTTP voice adapter uses to judge answers. Read on every call. */
export interface ProviderCallTuning {
  readonly requestTimeoutMs: number;
  readonly unavailableFromStatus: number;
  readonly unavailableStatuses: readonly number[];
}

export function nonEmpty(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new VoiceTransportError("invalid_request", `${field} is empty`);
  }
  return trimmed;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function stringField(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  return typeof v === "string" && v.trim().length > 0 ? v : null;
}

export interface ProviderCall {
  readonly url: string;
  readonly method: "GET" | "POST" | "DELETE";
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Record<string, unknown>;
  readonly tuning: ProviderCallTuning;
  readonly fetchFn: typeof fetch;
  /** Statuses that mean "nothing to do" (for example 404 when a room is already gone). */
  readonly okStatuses?: readonly number[];
}

/**
 * One bounded call to a provider's HTTP API. The timer stays armed until the body is read, so a
 * stalled body is bounded. Failures carry a kind and detail for logs; nothing here reaches a visitor.
 * Returns the parsed JSON object, or an empty object for an accepted status.
 */
export async function callProvider(call: ProviderCall): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), call.tuning.requestTimeoutMs);
  try {
    const response = await call.fetchFn(call.url, {
      method: call.method,
      headers: { ...call.headers, ...(call.body === undefined ? {} : { "content-type": "application/json" }) },
      ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
      signal: controller.signal,
    });
    if (call.okStatuses?.includes(response.status) === true) {
      return {};
    }
    if (!response.ok) {
      const unavailable =
        response.status >= call.tuning.unavailableFromStatus || call.tuning.unavailableStatuses.includes(response.status);
      throw new VoiceTransportError(unavailable ? "unavailable" : "rejected", `HTTP ${response.status}`);
    }
    const parsed = asRecord(await response.json());
    if (parsed === null) {
      throw new VoiceTransportError("bad_response", "answer is not an object");
    }
    return parsed;
  } catch (err) {
    if (err instanceof VoiceTransportError) throw err;
    const reason = err instanceof Error ? err.name : "error";
    throw new VoiceTransportError("unavailable", `request failed: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
}

/** The seed-default tuning, used when an adapter is built without admin settings (tests). */
export type ProviderTuningSource = () => Promise<ProviderCallTuning & { readonly maxTokenLifeSeconds: number }>;
