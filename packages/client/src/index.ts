import {
  computeClockSnapshot,
  selectBestClockSnapshot,
  type ClockPingSample,
  type ClockSyncSnapshot,
} from "../../../core";
import { withWholeAddresses } from "./stationFetch";
import { createPublicReads, readObjectFields, type PublicReads } from "./reads";

export type * from "./reads";

/**
 * `@euno/client` headless TypeScript SDK (ADR 0003).
 *
 * Enables external websites (Cloudflare, Vercel, or static hosts) to connect
 * to a `euno` control plane with bounded timeouts and typed errors. Public read
 * routes answer any site; routes that need sign-in answer only the sites the
 * admin lists in the `http` settings, and are called with the bearer token.
 */

export type { ClockPingSample, ClockSyncSnapshot };

export interface EunoClientConfig {
  readonly baseUrl: string;
  readonly channelId?: string;
  /** Request timeout in ms. Unset: the station's once its settings were read, else {@link DEFAULT_CLIENT_TIMEOUT_MS}. */
  readonly timeoutMs?: number;
  /** Smallest request timeout accepted, in ms. Unset: as above, else {@link DEFAULT_CLIENT_MIN_TIMEOUT_MS}. */
  readonly minTimeoutMs?: number;
  /** Clock pings per `syncClock()` call when none is given. Unset: as above, else {@link DEFAULT_CLIENT_CLOCK_SAMPLES}. */
  readonly clockSamples?: number;
  /** Pings slower than this round trip are dropped, in ms (default is the core clock default). */
  readonly maxClockRttMs?: number;
  readonly fetchImpl?: typeof fetch;
}

/** Starting values for the options above. A station's `clocks` settings (`GET /api/station-settings`) replace them. */
export const DEFAULT_CLIENT_TIMEOUT_MS = 8_000;
export const DEFAULT_CLIENT_MIN_TIMEOUT_MS = 500;
export const DEFAULT_CLIENT_CLOCK_SAMPLES = 3;

export interface HealthStatusPayload {
  readonly ok: true;
  readonly service: "euno";
  readonly serverTimeUtcMs: number;
}

/** Response shape returned by `GET /api/clock`. */
export interface ClockPayload {
  readonly ok: true;
  readonly channelId: string;
  readonly serverTimeUtcMs: number;
}

/**
 * Response shape returned by `GET /api/station-settings`: the station's playback and sound
 * settings, one object per group (`playback`, `driftServo`, `deviceTiers`, `transitions`,
 * `loudness`, `voiceBed`, `clocks`, `studioProtocol`, `tabOwnership`). Group fields are listed in `platform/settings`.
 */
export interface StationSettingsPayload {
  readonly ok: true;
  readonly settings: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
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

export interface EunoClient extends PublicReads {
  readonly baseUrl: string;
  readonly channelId: string;
  getHealth(signal?: AbortSignal): Promise<HealthStatusPayload>;
  getClock(signal?: AbortSignal): Promise<ClockPayload>;
  /**
   * The station's admin-set playback and sound values (`GET /api/station-settings`). From a good answer on, this
   * client uses the station's `clocks.clientTimeoutMs`, `clientMinTimeoutMs` and `clientClockSamples` for any of
   * those options it was not given.
   */
  getStationSettings(signal?: AbortSignal): Promise<StationSettingsPayload>;
  /**
   * Samples `GET /api/clock` `sampleCount` times using monotonic `performance.now()`
   * timing and returns the lowest-RTT `ClockSyncSnapshot`, or `null` if all samples fail.
   */
  syncClock(sampleCount?: number, signal?: AbortSignal): Promise<ClockSyncSnapshot | null>;
}

function isStationSettingsPayload(value: unknown): value is StationSettingsPayload {
  const fields = readObjectFields(value);
  return fields !== null && fields.get("ok") === true && readObjectFields(fields.get("settings")) !== null;
}

function isHealthPayload(value: unknown): value is HealthStatusPayload {
  const fields = readObjectFields(value);
  if (fields === null) {
    return false;
  }
  const serverTimeUtcMs = fields.get("serverTimeUtcMs");
  return (
    fields.get("ok") === true &&
    fields.get("service") === "euno" &&
    typeof serverTimeUtcMs === "number" &&
    Number.isFinite(serverTimeUtcMs)
  );
}

function isClockPayload(value: unknown): value is ClockPayload {
  const fields = readObjectFields(value);
  if (fields === null) {
    return false;
  }
  const serverTimeUtcMs = fields.get("serverTimeUtcMs");
  return (
    fields.get("ok") === true &&
    typeof fields.get("channelId") === "string" &&
    typeof serverTimeUtcMs === "number" &&
    Number.isFinite(serverTimeUtcMs)
  );
}

interface StationClientValues {
  readonly timeoutMs?: number;
  readonly minTimeoutMs?: number;
  readonly clockSamples?: number;
}

/** A whole number within the bounds the station itself enforces; anything else is left out. */
function wholeWithin(value: unknown, max: number): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max ? value : undefined;
}

function stationClientValues(payload: StationSettingsPayload): StationClientValues {
  const clocks = payload.settings["clocks"];
  const timeoutMs = wholeWithin(clocks?.["clientTimeoutMs"], 600_000);
  const minTimeoutMs = wholeWithin(clocks?.["clientMinTimeoutMs"], 600_000);
  const clockSamples = wholeWithin(clocks?.["clientClockSamples"], 50);
  return {
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(minTimeoutMs === undefined ? {} : { minTimeoutMs }),
    ...(clockSamples === undefined ? {} : { clockSamples }),
  };
}

function resolveTimeoutMs(rawTimeoutMs: number | undefined, minTimeoutMs: number): number {
  if (rawTimeoutMs === undefined || !Number.isFinite(rawTimeoutMs)) {
    return Math.max(minTimeoutMs, DEFAULT_CLIENT_TIMEOUT_MS);
  }
  return Math.max(minTimeoutMs, Math.trunc(rawTimeoutMs));
}

function classifyFetchError(
  error: unknown,
  label: string,
  timedOut: boolean,
  aborted: boolean,
  timeoutMs: number,
): EunoClientError {
  if (error instanceof EunoClientError) {
    return error;
  }
  if (timedOut) {
    return new EunoClientError("TIMEOUT", `${label} request timed out after ${timeoutMs}ms`);
  }
  if (aborted) {
    return new EunoClientError("ABORTED", `${label} request was aborted`);
  }
  return new EunoClientError("NETWORK", "Network error while contacting euno control plane");
}

async function parseValidatedJson<T>(
  response: Response,
  label: string,
  guard: (value: unknown) => value is T,
): Promise<T> {
  if (!response.ok) {
    throw new EunoClientError("HTTP", `${label} request failed (${response.status})`, response.status);
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new EunoClientError("INVALID_RESPONSE", `Malformed JSON in ${label.toLowerCase()} response`, response.status);
  }
  if (!guard(json)) {
    throw new EunoClientError("INVALID_RESPONSE", `Unexpected ${label.toLowerCase()} response shape`, response.status);
  }
  return json;
}

/**
 * Creates a headless `euno` client instance with bounded request timeouts.
 */
export function createEunoClient(config: EunoClientConfig): EunoClient {
  const normalizedBaseUrl = config.baseUrl.replace(/\/+$/, "");
  const channelId = config.channelId ?? "default";
  let station: StationClientValues = {};
  // What the integrator set wins over the station, and the station over the starting values.
  const requestTimeoutMs = (): number =>
    resolveTimeoutMs(config.timeoutMs ?? station.timeoutMs, config.minTimeoutMs ?? station.minTimeoutMs ?? DEFAULT_CLIENT_MIN_TIMEOUT_MS);
  const fetchFn = config.fetchImpl ?? globalThis.fetch;

  async function fetchValidatedJson<T>(
    url: string,
    label: string,
    guard: (value: unknown) => value is T,
    externalSignal?: AbortSignal,
  ): Promise<T> {
    if (externalSignal?.aborted) {
      throw new EunoClientError("ABORTED", "Request aborted before start");
    }

    const controller = new AbortController();
    const timeoutMs = requestTimeoutMs();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = (): void => {
      controller.abort();
    };
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

    try {
      const response = await fetchFn(url, {
        method: "GET",
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      const answer = await parseValidatedJson(response, label, guard);
      // A station that keeps files itself names them by path; another website needs the whole address.
      return JSON.parse(withWholeAddresses(JSON.stringify(answer), normalizedBaseUrl)) as T;
    } catch (error) {
      throw classifyFetchError(error, label, timedOut, controller.signal.aborted, timeoutMs);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  }

  function getHealth(externalSignal?: AbortSignal): Promise<HealthStatusPayload> {
    return fetchValidatedJson(`${normalizedBaseUrl}/api/health`, "Health", isHealthPayload, externalSignal);
  }

  function getClock(externalSignal?: AbortSignal): Promise<ClockPayload> {
    const url = `${normalizedBaseUrl}/api/clock?channelId=${encodeURIComponent(channelId)}`;
    return fetchValidatedJson(url, "Clock", isClockPayload, externalSignal);
  }

  async function getStationSettings(externalSignal?: AbortSignal): Promise<StationSettingsPayload> {
    const payload = await fetchValidatedJson(`${normalizedBaseUrl}/api/station-settings`, "Station settings", isStationSettingsPayload, externalSignal);
    station = stationClientValues(payload);
    return payload;
  }

  function read<T>(path: string, label: string, guard: (value: unknown) => value is T, signal?: AbortSignal): Promise<T> {
    return fetchValidatedJson(`${normalizedBaseUrl}${path}`, label, guard, signal);
  }
  const publicReads = createPublicReads(read, channelId);

  async function collectClockSample(externalSignal?: AbortSignal): Promise<ClockPingSample | null> {
    try {
      const clientSendMonoMs = Math.trunc(performance.now());
      const payload = await getClock(externalSignal);
      const clientReceiveMonoMs = Math.trunc(performance.now());
      const sample: ClockPingSample = {
        clientSendMonoMs,
        clientReceiveMonoMs,
        serverTimeUtcMs: payload.serverTimeUtcMs,
      };
      // Validate monotonicity and safe integer bounds immediately via core math.
      computeClockSnapshot(sample);
      return sample;
    } catch (error) {
      if (error instanceof EunoClientError && error.code === "ABORTED") {
        throw error;
      }
      return null;
    }
  }

  async function syncClock(
    sampleCount = config.clockSamples ?? station.clockSamples ?? DEFAULT_CLIENT_CLOCK_SAMPLES,
    externalSignal?: AbortSignal,
  ): Promise<ClockSyncSnapshot | null> {
    if (externalSignal?.aborted) {
      throw new EunoClientError("ABORTED", "Clock sync aborted before start");
    }
    if (!Number.isFinite(sampleCount)) {
      return null;
    }
    const targetSamples = Math.trunc(sampleCount);
    if (targetSamples <= 0) {
      return null;
    }

    const samples: ClockPingSample[] = [];
    for (let i = 0; i < targetSamples; i += 1) {
      const sample = await collectClockSample(externalSignal);
      if (sample !== null) {
        samples.push(sample);
      }
    }
    return config.maxClockRttMs === undefined
      ? selectBestClockSnapshot(samples)
      : selectBestClockSnapshot(samples, config.maxClockRttMs);
  }

  return {
    baseUrl: normalizedBaseUrl,
    channelId,
    getHealth,
    getClock,
    ...publicReads,
    getStationSettings,
    syncClock,
  };
}
